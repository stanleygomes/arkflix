// Package youtubetest é um Google de mentira pros testes: login, a API do
// YouTube e o RSS dos canais.
package youtubetest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// Valores que o Google de mentira aceita.
const (
	Refresh = "refresh-bom"
	Code    = "code-bom"
	List    = "PLver"
)

// Google guarda o estado da conta de mentira.
type Google struct {
	URL string

	mu      sync.Mutex
	Revoked bool            // o login foi revogado
	Broken  map[string]bool // canal cujo RSS falha
	Saved   []string        // vídeos da playlist List
	Details int             // quantas vezes pediram durações
}

// Set muda o estado sem corrida com o servidor.
func (g *Google) Set(fn func(*Google)) {
	g.mu.Lock()
	defer g.mu.Unlock()
	fn(g)
}

// ID monta um id de vídeo de 11 caracteres.
func ID(name string) string { return (name + "___________")[:11] }

func entry(id, title, link string, at time.Time) string {
	return fmt.Sprintf(`<entry><yt:videoId>%s</yt:videoId><title>%s</title><link rel="alternate" href="https://www.youtube.com/%s"/>
<published>%s</published><media:group><media:title>%s</media:title><media:description>Descrição</media:description>
<media:community><media:statistics views="42"/></media:community></media:group></entry>`, id, title, link, at.Format(time.RFC3339), title)
}

// New sobe o Google de mentira: canais UCa (2 vídeos, 1 short) e UCb (1 vídeo velho).
func New(t testing.TB) *Google {
	t.Helper()
	g := &Google{Broken: map[string]bool{}, Saved: []string{ID("salvo")}}
	mux := http.NewServeMux()
	reply := func(w http.ResponseWriter, status int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(v)
	}
	type m = map[string]any
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		defer g.mu.Unlock()
		ok := r.FormValue("client_id") == "id" && r.FormValue("client_secret") == "segredo" && !g.Revoked
		switch {
		case ok && r.FormValue("grant_type") == "refresh_token" && r.FormValue("refresh_token") == Refresh:
			reply(w, 200, m{"access_token": "acesso", "expires_in": 3600})
		case ok && r.FormValue("grant_type") == "authorization_code" && r.FormValue("code") == Code:
			reply(w, 200, m{"access_token": "acesso", "expires_in": 3600, "refresh_token": Refresh, "refresh_token_expires_in": 604800})
		default:
			reply(w, 400, m{"error": "invalid_grant"})
		}
	})
	api := func(pattern string, fn func(w http.ResponseWriter, r *http.Request)) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			g.mu.Lock()
			defer g.mu.Unlock()
			if r.Header.Get("Authorization") != "Bearer acesso" || g.Revoked {
				reply(w, 401, m{"error": m{"message": "login"}})
				return
			}
			fn(w, r)
		})
	}
	api("GET /api/subscriptions", func(w http.ResponseWriter, r *http.Request) {
		// uma inscrição por página
		id, title, next := "UCa", "Canal À", "p2"
		if r.FormValue("pageToken") == "p2" {
			id, title, next = "UCb", "Canal B", ""
		}
		reply(w, 200, m{"nextPageToken": next, "items": []m{{"snippet": m{"title": title, "resourceId": m{"channelId": id}}}}})
	})
	api("GET /api/playlists", func(w http.ResponseWriter, _ *http.Request) {
		reply(w, 200, m{"items": []m{{"id": List, "snippet": m{"title": "Ver depois"}}}})
	})
	api("GET /api/playlistItems", func(w http.ResponseWriter, r *http.Request) {
		items := []m{}
		for _, id := range g.Saved {
			if v := r.FormValue("videoId"); v == "" || v == id {
				items = append(items, m{"id": "item-" + id, "snippet": m{"title": "Vídeo " + id, "videoOwnerChannelTitle": "Outro canal",
					"publishedAt": "2026-01-02T03:04:05Z", "resourceId": m{"videoId": id}}})
			}
		}
		if r.FormValue("videoId") == "" {
			items = append(items, m{"id": "x", "snippet": m{"title": "Private video", "resourceId": m{"videoId": ID("privado")}}})
		}
		reply(w, 200, m{"items": items})
	})
	api("POST /api/playlistItems", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Snippet struct {
				PlaylistID string
				ResourceID struct{ VideoID string }
			}
		}
		json.NewDecoder(r.Body).Decode(&in)
		g.Saved = append(g.Saved, in.Snippet.ResourceID.VideoID)
		reply(w, 200, m{"id": "novo", "snippet": m{"title": "Vídeo novo", "videoOwnerChannelTitle": "Canal B"}})
	})
	api("DELETE /api/playlistItems", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.FormValue("id"), "item-")
		kept := []string{}
		for _, v := range g.Saved {
			if v != id {
				kept = append(kept, v)
			}
		}
		g.Saved = kept
		w.WriteHeader(204)
	})
	api("GET /api/videos", func(w http.ResponseWriter, r *http.Request) {
		g.Details++
		items := []m{}
		for id := range strings.SplitSeq(r.FormValue("id"), ",") {
			items = append(items, m{"id": id, "contentDetails": m{"duration": "PT1H2M3S"}, "statistics": m{"viewCount": "1000"}})
		}
		reply(w, 200, m{"items": items})
	})
	mux.HandleFunc("GET /rss", func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		defer g.mu.Unlock()
		ch, now := r.FormValue("channel_id"), time.Now().UTC()
		if g.Broken[ch] {
			http.Error(w, "fora do ar", 500)
			return
		}
		body := entry(ID("velho"), "Vídeo velho", "watch?v="+ID("velho"), now.AddDate(-1, 0, 0))
		if ch == "UCa" {
			body = entry(ID("novo"), "Edição de Vídeo &amp; mais", "watch?v="+ID("novo"), now.Add(-time.Hour)) +
				entry(ID("curto"), "Um short", "shorts/"+ID("curto"), now.Add(-2*time.Hour))
		}
		fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom"><title>Canal</title>%s</feed>`, body)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	g.URL = srv.URL
	return g
}
