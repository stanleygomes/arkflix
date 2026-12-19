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
	for _, c := range []struct {
		r    *http.Request
		want string
	}{
		{req("203.0.113.9:1234"), "203.0.113.9"},
		{req("203.0.113.9:1234", "198.51.100.1"), "203.0.113.9"}, // sem proxy, o cabeçalho é do cliente
		{req("172.19.0.2:1234", "198.51.100.1"), "198.51.100.1"},
		{req("172.19.0.2:1234", "192.0.2.7, 198.51.100.1"), "198.51.100.1"}, // o primeiro foi inventado
		{req("127.0.0.1:1", "lixo"), "127.0.0.1"},
		{req("[2001:db8:1:2:3::9]:1"), "2001:db8:1:2::/64"},
	} {
		if got := clientAddr(c.r); got != c.want {
			t.Errorf("%s %v: %q, quero %q", c.r.RemoteAddr, c.r.Header, got, c.want)
		}
	}
}

func TestGuard(t *testing.T) {
	g := newGuard()
	now := time.Now()
	g.now = func() time.Time { return now }
	bad := WithAddr(context.Background(), req("203.0.113.9:1"))
	home := WithAddr(context.Background(), req("198.51.100.1:1"))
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
		g.result(WithAddr(context.Background(), req("10.0.0.1:1", time.Unix(int64(i), 0).Format("15.4.5")+".1")), time.Unix(int64(i), 0).String(), false)
	}
	if len(g.m) > guardMax+2 {
		t.Fatalf("memória sem limite: %d", len(g.m))
	}
}
