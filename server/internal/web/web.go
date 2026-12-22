// Package web junta as APIs numa porta só, cada uma com o seu prefixo:
//
//	/music/...    Navidrome: /music/rest/* (Subsonic), /music/auth/login e
//	              /music/api/* (API nativa)
//	/cinema/...   Jellyfin (como se o BaseUrl dele fosse /cinema)
//	/games/...    RomM: /games/api/*, /games/assets/romm/*
//	/emulator/... emulador do Arkflix (EmulatorJS) e a página de jogar
//	/api/v1/...   API própria (OpenAPI em /api/v1/openapi.json, Swagger em /api/v1/docs)
//	/app/...      o web (só com --web-dir)
//	/health       saúde (sem login)
//
// Cliente de terceiro só deixa trocar o endereço do servidor, então o
// serviço vai no caminho, nunca em cabeçalho. Quem não aceita caminho usa um
// domínio por serviço (--music-host, --cinema-host, --games-host): nele o
// serviço atende na RAIZ, como o original.
package web

import (
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/api/admin"
	"github.com/stanleygomes/arkflix/server/internal/api/jellyfin"
	"github.com/stanleygomes/arkflix/server/internal/api/romm"
	"github.com/stanleygomes/arkflix/server/internal/api/subsonic"
	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/deps"
	"github.com/stanleygomes/arkflix/server/internal/emulator"
)

// Prefixos dos serviços.
const (
	MusicPrefix  = "/music"
	CinemaPrefix = "/cinema"
	GamesPrefix  = "/games"
	// EmulatorPrefix é o emulador do Arkflix (EmulatorJS) na mesma origem.
	EmulatorPrefix = "/emulator"
)

// New devolve o handler raiz.
func New(d *deps.Deps) http.Handler {
	sub, nat, rm, jf, adm := subsonic.New(d), subsonic.NewNative(d), romm.New(d), jellyfin.New(d), admin.New(d)
	music := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.ToLower(r.URL.Path)
		if strings.HasPrefix(p, "/rest/") || p == "/rest" {
			sub.ServeHTTP(w, r)
			return
		}
		nat.ServeHTTP(w, r)
	})
	emu := emulator.New(d)
	var app http.Handler
	if d.Config.WebDir != "" {
		app = spa(d.Config.WebDir, "/app/")
	}
	hosts := map[string]http.Handler{}
	for host, h := range map[string]http.Handler{d.Config.MusicHost: music, d.Config.CinemaHost: jf, d.Config.GamesHost: rm} {
		if host != "" {
			hosts[strings.ToLower(host)] = h
		}
	}
	proxies, err := auth.ParseProxies(d.Config.TrustedProxies)
	if err != nil {
		slog.Error("proxies confiáveis", "err", err) // Config.Check já barrou: só em teste
	}
	mux := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// o freio de força bruta conta por endereço
		r = r.WithContext(auth.WithAddr(r.Context(), auth.ClientAddr(r, proxies)))
		if h, ok := hosts[hostName(r.Host)]; ok {
			h.ServeHTTP(w, r) // domínio do serviço: atende na raiz
			return
		}
		p := strings.ToLower(r.URL.Path)
		switch {
		case p == "/health":
			w.Header().Set("Content-Type", "text/plain")
			w.Write([]byte("ok"))
		case app != nil && (p == "/app" || strings.HasPrefix(p, "/app/")):
			app.ServeHTTP(w, r)
		case strings.HasPrefix(p, admin.Prefix+"/") || p == admin.Prefix:
			adm.ServeHTTP(w, r)
		case under(p, MusicPrefix):
			strip(MusicPrefix, music).ServeHTTP(w, r)
		case under(p, CinemaPrefix):
			strip(CinemaPrefix, jf).ServeHTTP(w, r)
		case under(p, GamesPrefix):
			strip(GamesPrefix, rm).ServeHTTP(w, r)
		case under(p, EmulatorPrefix):
			strip(EmulatorPrefix, emu).ServeHTTP(w, r)
		case app != nil && p == "/":
			http.Redirect(w, r, "/app/", http.StatusFound)
		default:
			http.NotFound(w, r)
		}
	})
	return logRequests(recoverPanics(cors(d.Config.CORSOrigins, mux)))
}

// hostName tira a porta e põe em minúscula.
func hostName(h string) string {
	if host, _, err := net.SplitHostPort(h); err == nil {
		h = host
	}
	return strings.ToLower(strings.TrimSuffix(h, "."))
}

// under diz se p é o prefixo ou está embaixo dele.
func under(p, prefix string) bool { return p == prefix || strings.HasPrefix(p, prefix+"/") }

// strip tira o prefixo do caminho antes de passar pro serviço. O serviço
// continua achando que mora na raiz; os links que ele gera (imagem, stream)
// são relativos ao endereço que o cliente cadastrou, que já leva o prefixo.
func strip(prefix string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r2 := new(http.Request)
		*r2 = *r
		u := *r.URL
		// a rota casou o prefixo sem diferenciar maiúsculas ("/Cinema/..."):
		// tira do mesmo jeito, senão o serviço recebe o caminho com o prefixo
		u.Path = r.URL.Path
		if len(u.Path) >= len(prefix) && strings.EqualFold(u.Path[:len(prefix)], prefix) {
			u.Path = u.Path[len(prefix):]
		}
		if u.Path == "" {
			u.Path = "/"
		}
		u.RawPath = ""
		r2.URL = &u
		next.ServeHTTP(w, r2)
	})
}

type recorder struct {
	http.ResponseWriter
	status int
	bytes  int64
}

func (r *recorder) WriteHeader(s int) { r.status = s; r.ResponseWriter.WriteHeader(s) }
func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = 200
	}
	n, err := r.ResponseWriter.Write(b)
	r.bytes += int64(n)
	return n, err
}
func (r *recorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}
func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// segredos que clientes mandam na URL
var secretParams = []string{"api_key", "apikey", "api-key", "token", "t", "p", "s", "x-emby-token", "x-mediabrowser-token", "access_token", "password", "code", "state"}

// Redact tira senha e token da query pra ir pro log.
func Redact(u *url.URL) string {
	q := u.Query()
	for k := range q {
		for _, s := range secretParams {
			if strings.EqualFold(k, s) {
				q.Set(k, "***")
			}
		}
	}
	if len(q) == 0 {
		return u.Path
	}
	return u.Path + "?" + q.Encode()
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w}
		tv := fromChromecast(r)
		if tv {
			// o stream só loga no fim (20+ min): marca a hora em que a TV pediu
			slog.Info("cast: tv pediu", "method", r.Method, "url", Redact(r.URL), "range", r.Header.Get("Range"),
				"origin", r.Header.Get("Origin"), "ip", r.RemoteAddr, "ua", r.UserAgent())
		}
		next.ServeHTTP(rec, r)
		attrs := []any{"method", r.Method, "url", Redact(r.URL), "status", rec.status, "bytes", rec.bytes,
			"ms", time.Since(start).Milliseconds(), "ua", r.UserAgent()}
		if tv {
			attrs = append(attrs, "cast", true, "range", r.Header.Get("Range"), "ctx", r.Context().Err())
		}
		if tv && rec.status >= 400 {
			slog.Warn("http", attrs...)
			return
		}
		slog.Info("http", attrs...)
	})
}

// fromChromecast: pedido do receptor (token de cast ou o navegador da TV).
func fromChromecast(r *http.Request) bool {
	return isCastToken(r) || strings.Contains(r.UserAgent(), "CrKey")
}

func recoverPanics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil && v != http.ErrAbortHandler {
				slog.Error("panic", "url", Redact(r.URL), "err", v)
				http.Error(w, "erro interno", http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}
