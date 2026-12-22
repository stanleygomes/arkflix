package auth

import (
	"context"
	"fmt"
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

// WithAddr guarda no contexto o endereço do cliente (de ClientAddr).
func WithAddr(ctx context.Context, addr string) context.Context {
	return context.WithValue(ctx, addrKey{}, addr)
}

// Addr é o endereço guardado por WithAddr ("" numa chamada interna).
func Addr(ctx context.Context) string {
	addr, _ := ctx.Value(addrKey{}).(string)
	return addr
}

// Proxies são os proxies reversos confiáveis: só deles vale o
// X-Forwarded-For.
type Proxies []netip.Prefix

// ParseProxies lê endereços ("10.0.0.3") e redes ("172.16.0.0/12").
func ParseProxies(list []string) (Proxies, error) {
	var out Proxies
	for _, v := range list {
		v = strings.TrimSpace(v)
		if v == "" {
			continue
		}
		if p, err := netip.ParsePrefix(v); err == nil {
			out = append(out, p.Masked())
			continue
		}
		ip, err := netip.ParseAddr(v)
		if err != nil {
			return nil, fmt.Errorf("proxy confiável inválido: %q", v)
		}
		ip = ip.Unmap()
		out = append(out, netip.PrefixFrom(ip, ip.BitLen()))
	}
	return out, nil
}

func (ps Proxies) has(ip netip.Addr) bool {
	ip = ip.Unmap()
	for _, p := range ps {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// ClientAddr é o endereço de quem chamou. Só quando a conexão vem de um
// proxy confiável o X-Forwarded-For conta: dele, da direita pra esquerda,
// vale o primeiro endereço que não é proxy (o que o nosso proxy viu); o que
// está à esquerda disso o cliente pode ter inventado.
func ClientAddr(r *http.Request, trusted Proxies) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	ip = ip.Unmap().WithZone("")
	if !trusted.has(ip) {
		return ip.String()
	}
	var hops []string
	for _, v := range r.Header.Values("X-Forwarded-For") {
		hops = append(hops, strings.Split(v, ",")...)
	}
	for i := len(hops) - 1; i >= 0; i-- {
		seen, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
		if err != nil {
			break // lixo: não dá pra confiar no que vem antes
		}
		ip = seen.Unmap().WithZone("")
		if !trusted.has(ip) {
			break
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
	addr := Addr(ctx)
	if addr == "" {
		return "", ""
	}
	if ip, err := netip.ParseAddr(addr); err == nil && ip.Is6() { // um cliente IPv6 tem um /64 inteiro
		if p, err := ip.Prefix(64); err == nil {
			addr = p.String()
		}
	}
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
