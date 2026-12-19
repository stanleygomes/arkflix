package web

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

// Força bruta: depois de 10 erros nem a senha certa entra daquele endereço,
// em nenhuma das APIs; de outro endereço entra.
func TestLoginBruteForce(t *testing.T) {
	h := New(testkit.New(t).Deps)
	login := func(ip, pass string) int {
		r := httptest.NewRequest("POST", "/music/auth/login", strings.NewReader(fmt.Sprintf(`{"username":%q,"password":%q}`, testkit.User, pass)))
		r.RemoteAddr = ip + ":1"
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	for i := range 10 {
		if c := login("203.0.113.9", fmt.Sprint("errada", i)); c != 401 {
			t.Fatalf("tentativa %d: %d", i, c)
		}
	}
	if c := login("203.0.113.9", testkit.UserPass); c != 401 {
		t.Fatalf("passou do limite e entrou: %d", c)
	}
	r := httptest.NewRequest("GET", "/music/rest/ping.view?v=1.16.1&c=t&f=json&u="+testkit.User+"&p="+testkit.UserPass, nil)
	r.RemoteAddr = "203.0.113.9:2"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if strings.Contains(w.Body.String(), `"ok"`) {
		t.Fatal("a outra API escapou do limite")
	}
	if c := login("198.51.100.1", testkit.UserPass); c != 200 {
		t.Fatalf("trancou o dono em outro endereço: %d", c)
	}
}
