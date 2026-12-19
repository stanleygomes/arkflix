package auth

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

// Freio de força bruta, igual pras três APIs: passou do limite de erros, o
// login daquele endereço falha sem nem conferir a senha até a janela acabar.
// O limite é por endereço, não por conta: senão qualquer um trancaria o dono
// do lado de fora. Quem já tem token segue usando.
const (
	guardWindow  = 15 * time.Minute
	guardPerName = 10   // erros do mesmo endereço no mesmo usuário
	guardPerAddr = 50   // erros do mesmo endereço, somando os usuários
	guardMax     = 4096 // chaves em memória
)

type addrKey struct{}

// WithAddr guarda no contexto o endereço do cliente.
func WithAddr(ctx context.Context, r *http.Request) context.Context {
	return context.WithValue(ctx, addrKey{}, clientAddr(r))
}

// clientAddr: atrás de um proxy (rede privada) vale o último endereço do
// X-Forwarded-For, o que o próprio proxy viu; o resto o cliente inventa.
func clientAddr(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	if ip.Unmap().IsPrivate() || ip.IsLoopback() {
		list := r.Header.Values("X-Forwarded-For")
		if len(list) > 0 {
			last := list[len(list)-1]
			if seen, err := netip.ParseAddr(strings.TrimSpace(last[strings.LastIndex(last, ",")+1:])); err == nil {
				ip = seen
			}
		}
	}
	ip = ip.Unmap().WithZone("")
	if ip.Is6() { // um cliente IPv6 tem um /64 inteiro
		if p, err := ip.Prefix(64); err == nil {
			return p.String()
		}
	}
	return ip.String()
}

type fails struct {
	n     int
	until time.Time
}

type guard struct {
	mu  sync.Mutex
	m   map[string]fails
	now func() time.Time
}

func newGuard() *guard { return &guard{m: map[string]fails{}, now: time.Now} }

func guardKeys(ctx context.Context, name string) (perName, perAddr string) {
	addr, _ := ctx.Value(addrKey{}).(string)
	return addr + "|" + strings.ToLower(name), addr
}

func (g *guard) blocked(ctx context.Context, name string) bool {
	perName, perAddr := guardKeys(ctx, name)
	if perAddr == "" { // chamada interna, sem cliente
		return false
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.count(perName) >= guardPerName || g.count(perAddr) >= guardPerAddr
}

func (g *guard) count(key string) int {
	f, ok := g.m[key]
	if ok && g.now().After(f.until) {
		delete(g.m, key)
		return 0
	}
	return f.n
}

// result anota o login: erro soma, acerto zera só aquele usuário.
func (g *guard) result(ctx context.Context, name string, ok bool) {
	perName, perAddr := guardKeys(ctx, name)
	if perAddr == "" {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if ok {
		delete(g.m, perName)
		return
	}
	if len(g.m) >= guardMax {
		for k := range g.m {
			g.count(k) // tira os vencidos
		}
		for k := range g.m {
			if len(g.m) < guardMax {
				break
			}
			delete(g.m, k)
		}
	}
	for _, key := range []string{perName, perAddr} {
		n := g.count(key) + 1
		until := g.now().Add(guardWindow)
		if n > 1 {
			until = g.m[key].until
		}
		g.m[key] = fails{n: n, until: until}
	}
}
