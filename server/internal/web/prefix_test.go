package web

import (
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

func do(h http.Handler, method, target, host, body string, hdr map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if host != "" {
		req.Host = host
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// Cada serviço mora no seu prefixo; a raiz não serve mais as APIs de terceiros.
func TestPrefixos(t *testing.T) {
	k := testkit.New(t)
	h := New(k.Deps)
	ok := map[string]string{
		"/music/rest/ping?f=json":      `"status"`,
		"/cinema/System/Info/Public":   "ServerName",
		"/games/api/heartbeat":         "",
		"/api/v1/info":                 "arkflix-server",
		"/music/rest/PING.view?f=json": `"status"`,
		// o prefixo casa sem diferenciar maiúsculas: tem que sair do caminho igual
		"/Cinema/System/Info/Public": "ServerName",
		"/MUSIC/rest/ping?f=json":    `"status"`,
	}
	for path, want := range ok {
		r := do(h, "GET", path, "", "", nil)
		if r.Code != 200 || !strings.Contains(r.Body.String(), want) {
			t.Errorf("%s: %d %.80s", path, r.Code, r.Body.String())
		}
	}
	for _, path := range []string{"/rest/ping?f=json", "/System/Info/Public", "/api/heartbeat", "/arkflix/api/info", "/musica/rest/ping"} {
		if r := do(h, "GET", path, "", "", nil); r.Code != 404 {
			t.Errorf("%s na raiz devia dar 404, deu %d", path, r.Code)
		}
	}
	// o prefixo não pode virar substring: /musicx não é /music
	if r := do(h, "GET", "/musicx/rest/ping", "", "", nil); r.Code != 404 {
		t.Errorf("/musicx: %d", r.Code)
	}
}

// Domínio por serviço: nele o serviço atende na raiz, como o original.
func TestDominioPorServico(t *testing.T) {
	k := testkit.New(t)
	k.Config.MusicHost = "musica.exemplo.com"
	k.Config.CinemaHost = "filmes.exemplo.com"
	k.Config.GamesHost = "jogos.exemplo.com"
	h := New(k.Deps)
	cases := []struct{ host, path, want string }{
		{"musica.exemplo.com", "/rest/ping?f=json", `"status"`},
		{"musica.exemplo.com:443", "/rest/ping?f=json", `"status"`},
		{"FILMES.exemplo.com", "/System/Info/Public", "ServerName"},
		{"jogos.exemplo.com", "/api/heartbeat", ""},
	}
	for _, c := range cases {
		r := do(h, "GET", c.path, c.host, "", nil)
		if r.Code != 200 || !strings.Contains(r.Body.String(), c.want) {
			t.Errorf("%s%s: %d %.80s", c.host, c.path, r.Code, r.Body.String())
		}
	}
	// o domínio principal segue com os prefixos e sem as APIs na raiz
	if r := do(h, "GET", "/music/rest/ping?f=json", "arkflix.exemplo.com", "", nil); r.Code != 200 {
		t.Errorf("prefixo no domínio principal: %d", r.Code)
	}
	if r := do(h, "GET", "/rest/ping?f=json", "arkflix.exemplo.com", "", nil); r.Code != 404 {
		t.Errorf("raiz do domínio principal: %d", r.Code)
	}
	// o domínio de música não serve os filmes
	if r := do(h, "GET", "/System/Info/Public", "musica.exemplo.com", "", nil); r.Code == 200 && strings.Contains(r.Body.String(), "ServerName") {
		t.Errorf("domínio de música serviu o Jellyfin")
	}
}

// API nativa do Navidrome em /music: login com JWT e admin de usuários.
func TestNavidromeNativo(t *testing.T) {
	k := testkit.New(t)
	h := New(k.Deps)
	login := func(user, pass string) *httptest.ResponseRecorder {
		b, _ := json.Marshal(map[string]string{"username": user, "password": pass})
		return do(h, "POST", "/music/auth/login", "", string(b), map[string]string{"Content-Type": "application/json"})
	}
	if r := login(testkit.User, "errada"); r.Code != 401 {
		t.Fatalf("senha errada: %d", r.Code)
	}
	var adm struct {
		Token, SubsonicSalt, SubsonicToken string
		IsAdmin                            bool
	}
	r := login(testkit.Admin, testkit.AdminPass)
	if err := json.Unmarshal(r.Body.Bytes(), &adm); r.Code != 200 || err != nil || adm.Token == "" || !adm.IsAdmin {
		t.Fatalf("login: %d %s", r.Code, r.Body.String())
	}
	sum := md5.Sum([]byte(testkit.AdminPass + adm.SubsonicSalt))
	if adm.SubsonicToken != hex.EncodeToString(sum[:]) {
		t.Fatal("subsonicToken não bate com md5(senha+sal)")
	}
	q := url.Values{"u": {testkit.Admin}, "t": {adm.SubsonicToken}, "s": {adm.SubsonicSalt}, "v": {"1.16.1"}, "c": {"t"}, "f": {"json"}}
	if r := do(h, "GET", "/music/rest/ping?"+q.Encode(), "", "", nil); !strings.Contains(r.Body.String(), `"status":"ok"`) {
		t.Fatalf("ping com o token do login nativo: %s", r.Body.String())
	}
	nd := map[string]string{"X-ND-Authorization": "Bearer " + adm.Token, "Content-Type": "application/json"}

	if r := do(h, "GET", "/music/api/user", "", "", nil); r.Code != 401 {
		t.Fatalf("sem token: %d", r.Code)
	}
	r = do(h, "GET", "/music/api/user", "", "", nd)
	var us []struct {
		ID, UserName string
		IsAdmin      bool
	}
	if err := json.Unmarshal(r.Body.Bytes(), &us); r.Code != 200 || err != nil || len(us) < 2 || r.Header().Get("X-Total-Count") == "" {
		t.Fatalf("users: %d %s", r.Code, r.Body.String())
	}
	r = do(h, "POST", "/music/api/user", "", `{"userName":"bia","password":"segredo","isAdmin":false}`, nd)
	var made struct{ ID string }
	if err := json.Unmarshal(r.Body.Bytes(), &made); r.Code != 200 || err != nil || made.ID == "" {
		t.Fatalf("criar: %d %s", r.Code, r.Body.String())
	}
	if r := do(h, "PUT", "/music/api/user/"+made.ID, "", `{"isAdmin":true,"password":"outra"}`, nd); r.Code != 200 || !strings.Contains(r.Body.String(), `"isAdmin":true`) {
		t.Fatalf("editar: %d %s", r.Code, r.Body.String())
	}
	if r := login("bia", "outra"); r.Code != 200 {
		t.Fatalf("login com a senha nova: %d", r.Code)
	}
	if r := do(h, "DELETE", "/music/api/user/"+made.ID, "", "", nd); r.Code != 200 {
		t.Fatalf("apagar: %d", r.Code)
	}
	for _, p := range []string{"/music/api/library", "/music/api/player", "/music/api/transcoding"} {
		if r := do(h, "GET", p, "", "", nd); r.Code != 200 || !strings.HasPrefix(r.Body.String(), "[") {
			t.Errorf("%s: %d %s", p, r.Code, r.Body.String())
		}
	}
	// usuário comum não administra
	var nina struct{ Token string }
	json.Unmarshal(login(testkit.User, testkit.UserPass).Body.Bytes(), &nina)
	if r := do(h, "GET", "/music/api/user", "", "", map[string]string{"X-ND-Authorization": "Bearer " + nina.Token}); r.Code != 403 {
		t.Fatalf("comum listou usuários: %d", r.Code)
	}
}
