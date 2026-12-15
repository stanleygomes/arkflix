package admin

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// castTTL: quanto vale o token do Chromecast (um filme longo com pausas).
const castTTL = 8 * time.Hour

// castTrack é uma legenda em WebVTT.
type castTrack struct {
	Index    int    `json:"index"`
	Language string `json:"language"`
	Title    string `json:"title"`
	Path     string `json:"path"`
}

// castLink é o que o app precisa pra mandar o item pro Chromecast. Os
// caminhos são relativos à raiz do serviço de cinema (/cinema): quem chama
// junta com o endereço público que o Chromecast alcança.
type castLink struct {
	Token       string      `json:"token"`
	ExpiresAt   time.Time   `json:"expiresAt"`
	Mode        string      `json:"mode"` // direct (mp4 h264/aac) ou hls (o servidor converte)
	ContentType string      `json:"contentType"`
	MediaPath   string      `json:"mediaPath"`
	PosterPath  string      `json:"posterPath"`
	Subtitles   []castTrack `json:"subtitles"`
	Title       string      `json:"title"`
	Subtitle    string      `json:"subtitle"`
	Duration    float64     `json:"duration"`
}

// POST /items/{id}/cast
func (a *api) cast(w http.ResponseWriter, r *http.Request, u *auth.User) {
	it, err := a.item(r.Context(), r.PathValue("id"))
	if err != nil {
		internal(w, err)
		return
	}
	if it.Kind != store.KindMovie && it.Kind != store.KindEpisode {
		fail(w, http.StatusBadRequest, "só filmes e episódios vão pro Chromecast")
		return
	}
	tok, err := a.d.Auth.NewToken(r.Context(), auth.Token{UserID: u.ID, Kind: auth.KindCast, Name: it.ID, Client: "chromecast"}, auth.CastPrefix, castTTL)
	if err != nil {
		internal(w, err)
		return
	}
	forceHLS := r.URL.Query().Get("mode") == "hls"
	l := a.castLink(r, it, tok, forceHLS)
	_, why := castDecision(it)
	slog.Info("cast: link", append([]any{"user", u.Name, "item", it.ID, "name", it.Name, "mode", l.Mode,
		"forceHLS", forceHLS, "why", why, "subs", len(l.Subtitles), "duration", it.Duration}, mediaAttrs(it)...)...)
	writeJSON(w, http.StatusOK, l)
}

// mediaAttrs: o que o ffprobe viu do arquivo, pro log do cast.
func mediaAttrs(it *store.Item) []any {
	out := []any{"container", it.Container}
	v, au := firstStreams(it)
	if v != nil {
		out = append(out, "vcodec", v.Codec, "pixfmt", v.PixFmt, "level", v.Level, "res", fmt.Sprintf("%dx%d", v.Width, v.Height))
	}
	if au != nil {
		out = append(out, "acodec", au.Codec, "channels", au.Channels)
	}
	return out
}

func firstStreams(it *store.Item) (v, au *store.Stream) {
	for i := range it.Streams {
		s := &it.Streams[i]
		switch {
		case s.Type == "video" && v == nil:
			v = s
		case s.Type == "audio" && au == nil:
			au = s
		}
	}
	return v, au
}

// forceHLS: "tentar de novo" depois que a TV recusou o arquivo direto.
func (a *api) castLink(r *http.Request, it *store.Item, tok auth.Token, forceHLS bool) castLink {
	q := url.Values{"api_key": {tok.Token}, "MediaSourceId": {it.ID}}
	l := castLink{Token: tok.Token, ExpiresAt: tok.Expires, Title: it.Name, Duration: it.Duration}
	if !forceHLS && castDirect(it) {
		l.Mode, l.ContentType = "direct", "video/mp4"
		q.Set("static", "true")
		l.MediaPath = "/Videos/" + it.ID + "/stream?" + q.Encode()
	} else {
		l.Mode, l.ContentType = "hls", "application/x-mpegURL"
		q.Set("PlaySessionId", "cast-"+auth.RandomHex(6))
		q.Set("VideoCodec", "h264")
		q.Set("AudioCodec", "aac")
		q.Set("MaxWidth", "1920")
		l.MediaPath = "/Videos/" + it.ID + "/master.m3u8?" + q.Encode()
	}
	l.PosterPath = "/Items/" + it.ID + "/Images/Primary?maxWidth=480&api_key=" + url.QueryEscape(tok.Token)
	if it.Kind == store.KindEpisode {
		if s, err := a.d.Store.Item(r.Context(), it.SeriesID); err == nil {
			l.Title, l.Subtitle = s.Name, "T"+strconv.Itoa(it.ParentIndex)+" E"+strconv.Itoa(it.Index)+" · "+it.Name
		}
	} else if it.Year > 0 {
		l.Subtitle = strconv.Itoa(it.Year)
	}
	l.Subtitles = []castTrack{}
	for _, s := range it.Streams {
		if s.Type != "subtitle" || !textSubtitle(s.Codec) {
			continue
		}
		title := s.Title
		if title == "" {
			title = s.Language
		}
		l.Subtitles = append(l.Subtitles, castTrack{Index: s.Index, Language: s.Language, Title: title,
			Path: "/Videos/" + it.ID + "/" + it.ID + "/Subtitles/" + strconv.Itoa(s.Index) + "/Stream.vtt?api_key=" + url.QueryEscape(tok.Token)})
	}
	return l
}

// castDirect: o Chromecast toca o arquivo como está (mp4 com H.264 8 bits até
// 1080p/nível 4.1 e áudio AAC ou MP3 de até 2 canais); o resto passa pelo HLS do servidor.
func castDirect(it *store.Item) bool {
	ok, _ := castDecision(it)
	return ok
}

// castDecision diz se vai direto e, se não, por quê (vai pro log).
func castDecision(it *store.Item) (bool, string) {
	c := strings.ToLower(it.Container)
	if !strings.Contains(c, "mp4") && !strings.Contains(c, "mov") && !strings.Contains(c, "m4v") {
		return false, "container " + it.Container
	}
	v, au := firstStreams(it)
	switch {
	case v == nil:
		return false, "sem vídeo"
	case au == nil:
		return false, "sem áudio"
	case !strings.EqualFold(v.Codec, "h264"):
		return false, "vídeo " + v.Codec
	case v.PixFmt != "" && v.PixFmt != "yuv420p":
		return false, "pixfmt " + v.PixFmt
	case v.Level > 41:
		return false, "nível " + strconv.Itoa(v.Level)
	case v.Width > 1920 || v.Height > 1088:
		return false, fmt.Sprintf("resolução %dx%d", v.Width, v.Height)
	// o Default Media Receiver do Chromecast 3ª geração falha (IDLE/ERROR) com
	// AAC multicanal: só estéreo (ou mono) vai direto; 5.1 passa pelo HLS
	case au.Channels > 2:
		return false, "áudio com " + strconv.Itoa(au.Channels) + " canais"
	}
	switch strings.ToLower(au.Codec) {
	case "aac", "mp3":
		return true, "direto"
	}
	return false, "áudio " + au.Codec
}

func textSubtitle(codec string) bool {
	switch strings.ToLower(codec) {
	case "subrip", "srt", "ass", "ssa", "webvtt", "vtt", "mov_text", "text":
		return true
	}
	return false
}
