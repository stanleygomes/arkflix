package subsonic

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

// /api/user é da tela de admin do web: quem não é admin não vê nem a si.
func TestNativeUsersAdminOnly(t *testing.T) {
	k := testkit.New(t)
	h := NewNative(k.Deps)
	token := func(user, pass string) string {
		r := httptest.NewRequest(http.MethodPost, "/auth/login", strings.NewReader(`{"username":"`+user+`","password":"`+pass+`"}`))
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		var out struct{ Token string }
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || out.Token == "" {
			t.Fatalf("login %s: %d %s", user, w.Code, w.Body.String())
		}
		return out.Token
	}
	get := func(tok, path string) int {
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.Header.Set("X-ND-Authorization", "Bearer "+tok)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	admin, nina := token(testkit.Admin, testkit.AdminPass), token(testkit.User, testkit.UserPass)
	if c := get(admin, "/api/user"); c != http.StatusOK {
		t.Fatalf("admin lista: %d", c)
	}
	for _, p := range []string{"/api/user", "/api/user/" + k.PlainUser.ID, "/api/user/" + k.AdminUser.ID} {
		if c := get(nina, p); c != http.StatusForbidden {
			t.Fatalf("nina %s: %d", p, c)
		}
	}
}
