package admin_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
	"github.com/stanleygomes/arkflix/server/internal/web"
)

// login manda uma senha errada com os X-Forwarded-For dados (um por linha).
func login(t *testing.T, url string, xff ...string) int {
	t.Helper()
	r, _ := http.NewRequest("POST", url+"/api/v1/auth/login", strings.NewReader(`{"username":"`+testkit.Admin+`","password":"errada"}`))
	r.Header.Set("Content-Type", "application/json")
	for _, v := range xff {
		r.Header.Add("X-Forwarded-For", v)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

// Trocar o X-Forwarded-For não escapa do freio: sem proxy confiável ele não
// vale, e atrás do proxy vale o endereço que o proxy viu (o da direita), não
// o primeiro, que o cliente escreve.
func TestLoginGuardForwardedFor(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		proxies []string
		xff     func(i int) []string
	}{
		{"sem proxy", nil, func(i int) []string { return []string{fmt.Sprintf("203.0.113.%d", i)} }},
		{"atrás do proxy", []string{"127.0.0.1"}, func(i int) []string {
			return []string{fmt.Sprintf("203.0.113.%d", i), "198.51.100.1"}
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			k := testkit.New(t)
			k.Config.TrustedProxies = c.proxies
			srv := httptest.NewServer(web.New(k.Deps))
			defer srv.Close()
			for i := range 10 {
				if code := login(t, srv.URL, c.xff(i)...); code != http.StatusUnauthorized {
					t.Fatalf("tentativa %d: %d", i, code)
				}
			}
			if code := login(t, srv.URL, c.xff(99)...); code != http.StatusTooManyRequests {
				t.Errorf("trocou o X-Forwarded-For e escapou: %d", code)
			}
		})
	}
}
