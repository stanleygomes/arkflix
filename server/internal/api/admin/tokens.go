package admin

import (
	"crypto/sha256"
	"encoding/hex"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
)

// Tokens de API: o que a CLI (e um agente) usa. Não expiram, têm nome e só
// valem na /api/v1. O id público é o começo do sha256 do token: dá pra
// listar e revogar sem mostrar o token de novo.

func tokenID(tok string) string {
	sum := sha256.Sum256([]byte(tok))
	return hex.EncodeToString(sum[:])[:12]
}

func tokenJSON(t auth.Token) map[string]any {
	return map[string]any{"id": tokenID(t.Token), "name": t.Client, "device": t.Device,
		"createdAt": date(t.Created), "lastUsed": date(t.LastUsed)}
}

// guard: no máximo 10 senhas erradas por endereço a cada 10 minutos.
type guard struct {
	mu   sync.Mutex
	seen map[string][]time.Time
}

const (
	guardMax    = 10
	guardWindow = 10 * time.Minute
)

func (g *guard) recent(key string, now time.Time) []time.Time {
	var keep []time.Time
	for _, t := range g.seen[key] {
		if now.Sub(t) < guardWindow {
			keep = append(keep, t)
		}
	}
	return keep
}

func (g *guard) blocked(key string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	return len(g.recent(key, time.Now())) >= guardMax
}

func (g *guard) fail(key string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.seen == nil {
		g.seen = map[string][]time.Time{}
	}
	now := time.Now()
	g.seen[key] = append(g.recent(key, now), now)
}

// clientIP: o endereço de quem chamou. Atrás do proxy (conexão de rede
// privada), vale o X-Forwarded-For que o proxy põe.
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if ip := net.ParseIP(host); ip != nil && (ip.IsPrivate() || ip.IsLoopback()) {
		if fwd := r.Header.Get("X-Forwarded-For"); fwd != "" {
			parts := strings.Split(fwd, ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	return host
}

// POST /auth/login {username, password, name?} -> token de API novo
func (a *api) login(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	ip := clientIP(r)
	if a.guard.blocked(ip) {
		fail(w, http.StatusTooManyRequests, "muitas tentativas: espere uns minutos")
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Name     string `json:"name"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	u, err := a.d.Auth.Login(r.Context(), strings.TrimSpace(body.Username), body.Password)
	if err != nil {
		a.guard.fail(ip)
		fail(w, http.StatusUnauthorized, "usuário ou senha errados")
		return
	}
	a.issue(w, r, u, body.Name)
}

// POST /tokens {name?}: outro token pro mesmo usuário (pra um agente, por exemplo)
func (a *api) createToken(w http.ResponseWriter, r *http.Request, u *auth.User) {
	var body struct {
		Name string `json:"name"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	a.issue(w, r, u, body.Name)
}

func (a *api) issue(w http.ResponseWriter, r *http.Request, u *auth.User, name string) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "arkflix cli"
	}
	if len(name) > 80 || strings.ContainsFunc(name, func(r rune) bool { return r < 0x20 || r == 0x7f }) {
		fail(w, http.StatusBadRequest, "nome inválido")
		return
	}
	t, err := a.d.Auth.NewToken(r.Context(), auth.Token{UserID: u.ID, Kind: auth.KindAPI, Client: name,
		Device: clientIP(r), DeviceID: auth.RandomHex(8)}, auth.APIPrefix, 0)
	if err != nil {
		internal(w, err)
		return
	}
	out := tokenJSON(t)
	out["token"] = t.Token
	out["user"] = userJSON(u)
	writeJSON(w, http.StatusCreated, out)
}

// GET /tokens: os tokens de API do usuário (sem o valor)
func (a *api) listTokens(w http.ResponseWriter, r *http.Request, u *auth.User) {
	list, err := a.d.Auth.Tokens(r.Context(), u.ID, auth.KindAPI)
	if err != nil {
		internal(w, err)
		return
	}
	cur := tokenID(requestToken(r))
	out := []map[string]any{}
	for _, t := range list {
		j := tokenJSON(t)
		j["current"] = j["id"] == cur
		out = append(out, j)
	}
	writeJSON(w, http.StatusOK, out)
}

// DELETE /tokens/{id}: revoga um token de API do usuário ("current" = o desta chamada)
func (a *api) revokeToken(w http.ResponseWriter, r *http.Request, u *auth.User) {
	id := r.PathValue("id")
	if id == "current" {
		id = tokenID(requestToken(r))
	}
	list, err := a.d.Auth.Tokens(r.Context(), u.ID, auth.KindAPI)
	if err != nil {
		internal(w, err)
		return
	}
	for _, t := range list {
		if tokenID(t.Token) == id {
			if err := a.d.Auth.RevokeToken(r.Context(), t.Token); err != nil {
				internal(w, err)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	fail(w, http.StatusNotFound, "token não encontrado")
}
