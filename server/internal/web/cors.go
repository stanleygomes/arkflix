package web

import (
	"net/http"
	"strings"
)

const (
	corsMethods = "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD"
	corsHeaders = "Accept, Accept-Language, Authorization, Cache-Control, Content-Type, Origin, Range, " +
		"X-Emby-Authorization, X-Emby-Token, X-MediaBrowser-Token, X-Requested-With"
	corsExpose = "Content-Range, Content-Length, Accept-Ranges, Content-Disposition"
)

// corsFor libera as origens da lista pras três APIs (Subsonic e RomM não
// respondiam CORS; Jellyfin e a API própria liberavam tudo). Lista vazia =
// não mexe em nada. Com lista: origem permitida recebe o cabeçalho com a
// própria origem (ou *), e origem de fora perde os cabeçalhos CORS, mesmo os
// que a API poria. O preflight (OPTIONS) é respondido aqui.
// desktopOrigins: o app desktop abre o web na janela do Wails, com origem
// wails://wails (Linux e macOS) ou http://wails.localhost (Windows). Nenhum
// site tem essas origens: sempre liberadas, com ou sem --cors-origin.
var desktopOrigins = []string{"wails://wails", "http://wails.localhost"}

func isDesktopOrigin(origin string) bool {
	for _, o := range desktopOrigins {
		if strings.EqualFold(origin, o) {
			return true
		}
	}
	return false
}

// cors: sem lista, só o app desktop ganha CORS (o resto segue como a API
// responde); com lista, vale a lista mais o app desktop.
func cors(origins []string, next http.Handler) http.Handler {
	if len(origins) == 0 {
		desktop := corsFor(desktopOrigins, next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if isDesktopOrigin(r.Header.Get("Origin")) {
				desktop.ServeHTTP(w, r)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
	return corsFor(append(append([]string{}, origins...), desktopOrigins...), next)
}

func corsFor(origins []string, next http.Handler) http.Handler {
	any := false
	allowed := map[string]bool{}
	for _, o := range origins {
		if o == "*" {
			any = true
		}
		allowed[strings.ToLower(o)] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin == "" {
			next.ServeHTTP(w, r)
			return
		}
		// o token de cast já é a credencial do item: o receptor do Chromecast
		// (origem do Google) lê a mídia dele de qualquer origem
		ok := any || allowed[strings.ToLower(origin)] || isCastToken(r)
		any := any || isCastToken(r)
		if ok && r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
			h := w.Header()
			setCORS(h, origin, any)
			h.Set("Access-Control-Allow-Methods", corsMethods)
			if req := r.Header.Get("Access-Control-Request-Headers"); req != "" {
				h.Set("Access-Control-Allow-Headers", req)
			} else {
				h.Set("Access-Control-Allow-Headers", corsHeaders)
			}
			h.Set("Access-Control-Max-Age", "86400")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(&corsWriter{ResponseWriter: w, origin: origin, ok: ok, any: any}, r)
	})
}

func setCORS(h http.Header, origin string, any bool) {
	if any {
		h.Set("Access-Control-Allow-Origin", "*")
	} else {
		h.Set("Access-Control-Allow-Origin", origin)
		h.Add("Vary", "Origin")
	}
	h.Set("Access-Control-Expose-Headers", corsExpose)
}

// corsWriter acerta os cabeçalhos CORS no momento em que a resposta começa.
type corsWriter struct {
	http.ResponseWriter
	origin  string
	ok, any bool
	started bool
}

func (c *corsWriter) start() {
	if c.started {
		return
	}
	c.started = true
	h := c.Header()
	if !c.ok {
		for k := range h {
			if strings.HasPrefix(k, "Access-Control-") {
				h.Del(k)
			}
		}
		return
	}
	setCORS(h, c.origin, c.any)
}

func (c *corsWriter) WriteHeader(code int) { c.start(); c.ResponseWriter.WriteHeader(code) }
func (c *corsWriter) Write(b []byte) (int, error) {
	c.start()
	return c.ResponseWriter.Write(b)
}
func (c *corsWriter) Flush() {
	c.start()
	if f, ok := c.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}
func (c *corsWriter) Unwrap() http.ResponseWriter { return c.ResponseWriter }

func isCastToken(r *http.Request) bool {
	return strings.HasPrefix(r.URL.Query().Get("api_key"), "cast_")
}
