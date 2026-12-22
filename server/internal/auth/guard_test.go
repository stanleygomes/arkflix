package auth

import (
	"context"
	"net/http"
	"testing"
	"time"
)

func req(remote string, forwarded ...string) *http.Request {
	r := &http.Request{RemoteAddr: remote, Header: http.Header{}}
	for _, f := range forwarded {
		r.Header.Add("X-Forwarded-For", f)
	}
	return r
}

func TestClientAddr(t *testing.T) {
	proxies, err := ParseProxies([]string{"172.19.0.0/16", "10.0.0.3", "127.0.0.1"})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		r    *http.Request
		want string
	}{
		{req("203.0.113.9:1234"), "203.0.113.9"},
		{req("203.0.113.9:1234", "198.51.100.1"), "203.0.113.9"}, // sem proxy, o cabeçalho é do cliente
		// na LAN sem proxy, o vizinho não escolhe o próprio endereço
		{req("192.168.1.50:1234", "198.51.100.1"), "192.168.1.50"},
		{req("172.19.0.2:1234", "198.51.100.1"), "198.51.100.1"},
		{req("172.19.0.2:1234", "192.0.2.7, 198.51.100.1"), "198.51.100.1"},   // o primeiro foi inventado
		{req("172.19.0.2:1234", "192.0.2.7", "198.51.100.1"), "198.51.100.1"}, // cabeçalho repetido = uma lista só
		// dois proxies confiáveis: vale o 1º da direita que não é proxy
		{req("172.19.0.2:1234", "192.0.2.7, 198.51.100.1, 10.0.0.3"), "198.51.100.1"},
		{req("172.19.0.2:1234", "10.0.0.3"), "10.0.0.3"}, // só proxies: o da ponta
		{req("127.0.0.1:1", "lixo"), "127.0.0.1"},
		{req("[2001:db8:1:2:3::9]:1"), "2001:db8:1:2:3::9"},
	} {
		if got := ClientAddr(c.r, proxies); got != c.want {
			t.Errorf("%s %v: %q, quero %q", c.r.RemoteAddr, c.r.Header, got, c.want)
		}
	}
	// sem proxy configurado, ninguém manda no endereço
	if got := ClientAddr(req("127.0.0.1:1", "198.51.100.1"), nil); got != "127.0.0.1" {
		t.Errorf("sem proxy: %q", got)
	}
	if _, err := ParseProxies([]string{"lixo"}); err == nil {
		t.Error("aceitou proxy inválido")
	}
}

func TestGuardKeyIPv6(t *testing.T) {
	// um cliente IPv6 tem um /64 inteiro: conta junto
	_, a := guardKeys(WithAddr(context.Background(), "2001:db8:1:2:3::9"), "ana")
	_, b := guardKeys(WithAddr(context.Background(), "2001:db8:1:2:ffff::1"), "ana")
	if a != b || a != "2001:db8:1:2::/64" {
		t.Errorf("chaves %q %q", a, b)
	}
}

func TestGuard(t *testing.T) {
	g := newGuard()
	now := time.Now()
	g.now = func() time.Time { return now }
	bad := WithAddr(context.Background(), "203.0.113.9")
	home := WithAddr(context.Background(), "198.51.100.1")
	for range guardPerName {
		if g.blocked(bad, "ana") {
			t.Fatal("bloqueou antes do limite")
		}
		g.result(bad, "ana", false)
	}
	if !g.blocked(bad, "ANA") {
		t.Fatal("não bloqueou no limite")
	}
	if g.blocked(home, "ana") || g.blocked(bad, "bia") || g.blocked(context.Background(), "ana") {
		t.Fatal("bloqueou quem não errou")
	}
	for i := range guardPerAddr {
		g.result(bad, "nome"+string(rune('a'+i)), false)
	}
	if !g.blocked(bad, "bia") {
		t.Fatal("trocar de usuário escapou do limite por endereço")
	}
	now = now.Add(guardWindow + time.Second)
	if g.blocked(bad, "ana") {
		t.Fatal("a janela não venceu")
	}
	g.result(home, "ana", false)
	g.result(home, "ana", true)
	if g.count("198.51.100.1|ana") != 0 {
		t.Fatal("o acerto não zerou")
	}
	for i := range guardMax * 2 {
		g.result(WithAddr(context.Background(), time.Unix(int64(i), 0).Format("15.4.5")+".1"), time.Unix(int64(i), 0).String(), false)
	}
	if len(g.m) > guardMax+2 {
		t.Fatalf("memória sem limite: %d", len(g.m))
	}
}
