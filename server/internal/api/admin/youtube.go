package admin

import (
	"errors"
	"html/template"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
	"github.com/stanleygomes/arkflix/server/internal/youtube"
)

// youtubeAPI são as rotas /youtube: cada usuário vê só a conta dele.
type youtubeAPI struct {
	yt *youtube.Service
	au *auth.Auth
}

// youtube responde 404 nas rotas quando o servidor não tem as credenciais do Google.
func (a *api) youtube(fn func(youtubeAPI, http.ResponseWriter, *http.Request, *auth.User)) handlerFunc {
	return func(w http.ResponseWriter, r *http.Request, u *auth.User) {
		if a.d.YouTube == nil {
			fail(w, http.StatusNotFound, "YouTube desligado neste servidor (faltam as credenciais do Google)")
			return
		}
		fn(youtubeAPI{a.d.YouTube, a.d.Auth}, w, r, u)
	}
}

func youtubeFail(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		fail(w, http.StatusNotFound, "não encontrado")
	case errors.Is(err, youtube.ErrNotConnected), errors.Is(err, youtube.ErrAuth), errors.Is(err, youtube.ErrNoRedirect):
		fail(w, http.StatusConflict, err.Error())
	default:
		slog.Warn("youtube", "err", err)
		fail(w, http.StatusBadGateway, "o YouTube não respondeu como esperado")
	}
}

// GET /youtube
func (y youtubeAPI) status(w http.ResponseWriter, r *http.Request, u *auth.User) {
	st, err := y.yt.Status(r.Context(), u.ID)
	if err != nil {
		internal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

// POST /youtube/login
func (y youtubeAPI) login(w http.ResponseWriter, _ *http.Request, u *auth.User) {
	link, err := y.yt.LoginURL(u.ID)
	if err != nil {
		youtubeFail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": link})
}

var callbackPage = template.Must(template.New("").Parse(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{.Title}}</title><style>:root{color-scheme:light dark}body{font:17px/1.6 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem}</style></head>
<body><h1>{{.Title}}</h1><p>{{.Text}}</p>
{{if .State}}<form method="post" action="callback"><input type="hidden" name="state" value="{{.State}}">
<input type="hidden" name="code" value="{{.Code}}"><button style="font:inherit;padding:.5rem 1.25rem">Conectar</button></form>{{end}}
</body></html>`))

type callbackData struct{ Title, Text, State, Code string }

var callbackFailed = callbackData{Title: "Não deu pra conectar", Text: "O login do Google não foi concluído. Volte pro Arkflix e comece de novo."}

func writeCallback(w http.ResponseWriter, status int, page callbackData) {
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
	w.WriteHeader(status)
	callbackPage.Execute(w, page)
}

// GET /youtube/callback: o navegador volta do Google aqui, sem token; quem diz
// de que usuário é o login é o state. Nada é gravado ainda: a página mostra em
// que usuário do Arkflix a conta do Google vai entrar e pede a confirmação.
// Sem isso, quem começa o login podia mandar o link pra outra pessoa e ficar
// com a conta do YouTube dela.
func (y youtubeAPI) callback(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	q := r.URL.Query()
	uid, ok := y.yt.PendingUser(q.Get("state"))
	if !ok || q.Get("code") == "" {
		writeCallback(w, http.StatusBadRequest, callbackFailed)
		return
	}
	u, err := y.au.User(r.Context(), uid)
	if err != nil {
		writeCallback(w, http.StatusBadRequest, callbackFailed)
		return
	}
	writeCallback(w, http.StatusOK, callbackData{
		Title: "Conectar o YouTube?",
		Text:  "A conta do Google em que você acabou de entrar vai ser ligada ao usuário \"" + u.Name + "\" do Arkflix. Se não foi você que pediu, feche esta aba.",
		State: q.Get("state"), Code: q.Get("code"),
	})
}

// POST /youtube/callback (formulário da página acima): conclui o login.
func (y youtubeAPI) confirm(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<16)
	if err := y.yt.Finish(r.Context(), r.PostFormValue("state"), r.PostFormValue("code")); err != nil {
		slog.Warn("youtube: login", "err", err)
		writeCallback(w, http.StatusBadRequest, callbackFailed)
		return
	}
	writeCallback(w, http.StatusOK, callbackData{Title: "YouTube conectado", Text: "Pode fechar esta aba e voltar pro Arkflix. Os vídeos chegam em instantes."})
}

// PUT /youtube/account {refreshToken}
func (y youtubeAPI) connect(w http.ResponseWriter, r *http.Request, u *auth.User) {
	var in struct{ RefreshToken string }
	if !readJSON(w, r, &in) {
		return
	}
	token := strings.TrimSpace(in.RefreshToken)
	if token == "" {
		fail(w, http.StatusBadRequest, "falta refreshToken")
		return
	}
	if err := y.yt.Connect(r.Context(), u.ID, token); err != nil {
		youtubeFail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// DELETE /youtube/account
func (y youtubeAPI) disconnect(w http.ResponseWriter, r *http.Request, u *auth.User) {
	if err := y.yt.Disconnect(r.Context(), u.ID); err != nil {
		internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /youtube/sync
func (y youtubeAPI) sync(w http.ResponseWriter, r *http.Request, u *auth.User) {
	st, err := y.yt.Status(r.Context(), u.ID)
	if err != nil {
		internal(w, err)
		return
	}
	if !st.Connected {
		youtubeFail(w, youtube.ErrNotConnected)
		return
	}
	y.yt.Trigger()
	writeJSON(w, http.StatusAccepted, map[string]any{})
}

// GET /youtube/channels
func (y youtubeAPI) channels(w http.ResponseWriter, r *http.Request, u *auth.User) {
	out, err := y.yt.Channels(r.Context(), u.ID)
	if err != nil {
		internal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /youtube/videos
func (y youtubeAPI) videos(w http.ResponseWriter, r *http.Request, u *auth.User) {
	q := r.URL.Query()
	num := func(name string, def, top int) int {
		n, err := strconv.Atoi(q.Get(name))
		if err != nil || n < 0 {
			return def
		}
		return min(n, top)
	}
	items, total, err := y.yt.Videos(r.Context(), u.ID, youtube.Filter{
		Channel: q.Get("channel"), Query: q.Get("q"), Days: num("days", 0, 3650), Shorts: q.Get("shorts") == "1",
		Limit: num("limit", 24, 200), Offset: num("offset", 0, 1<<30),
	})
	if err != nil {
		internal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"total": total, "items": items})
}

// GET /youtube/playlists
func (y youtubeAPI) playlists(w http.ResponseWriter, r *http.Request, u *auth.User) {
	out, err := y.yt.Playlists(r.Context(), u.ID)
	if err != nil {
		internal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /youtube/playlists/{id}
func (y youtubeAPI) playlist(w http.ResponseWriter, r *http.Request, u *auth.User) {
	p, items, err := y.yt.Playlist(r.Context(), u.ID, r.PathValue("id"))
	if err != nil {
		internal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": p.ID, "title": p.Title, "count": p.Count, "items": items})
}

// POST /youtube/playlists/{id}/videos {video}: link ou id
func (y youtubeAPI) add(w http.ResponseWriter, r *http.Request, u *auth.User) {
	var in struct{ Video string }
	if !readJSON(w, r, &in) {
		return
	}
	id := youtube.VideoID(in.Video)
	if id == "" {
		fail(w, http.StatusBadRequest, "não achei o vídeo: mande o link do YouTube")
		return
	}
	added, err := y.yt.Add(r.Context(), u.ID, r.PathValue("id"), id)
	if err != nil {
		youtubeFail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "added": added})
}

// DELETE /youtube/playlists/{id}/videos/{videoId}
func (y youtubeAPI) remove(w http.ResponseWriter, r *http.Request, u *auth.User) {
	id := youtube.VideoID(r.PathValue("videoId"))
	if id == "" {
		fail(w, http.StatusBadRequest, "vídeo inválido")
		return
	}
	if err := y.yt.Remove(r.Context(), u.ID, r.PathValue("id"), id); err != nil {
		youtubeFail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
