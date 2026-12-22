package web

import (
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

func webDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	must := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.MkdirAll(filepath.Join(dir, "assets"), 0o755))
	must(os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>web</html>"), 0o644))
	must(os.WriteFile(filepath.Join(dir, "assets", "app.js"), []byte("console.log(1)"), 0o644))
	return dir
}

func get(h http.Handler, method, url string, hdr map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, url, nil)
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestServeWebEmApp(t *testing.T) {
	k := testkit.New(t)
	k.Config.WebDir = webDir(t)
	h := New(k.Deps)

	if r := get(h, "GET", "/app/", nil); r.Code != 200 || r.Body.String() != "<html>web</html>" {
		t.Fatalf("index: %d %q", r.Code, r.Body.String())
	}
	if r := get(h, "GET", "/app/music/albuns", nil); r.Code != 200 || r.Body.String() != "<html>web</html>" {
		t.Fatalf("fallback SPA: %d %q", r.Code, r.Body.String())
	}
	r := get(h, "GET", "/app/assets/app.js", nil)
	if r.Code != 200 || r.Body.String() != "console.log(1)" || r.Header().Get("Cache-Control") == "no-cache" {
		t.Fatalf("asset: %d %q %v", r.Code, r.Body.String(), r.Header())
	}
	if r := get(h, "GET", "/app/assets/nao-existe.js", nil); r.Code != 404 {
		t.Fatalf("asset faltando deveria dar 404, deu %d", r.Code)
	}
	if r := get(h, "GET", "/app", nil); r.Code != 301 || r.Header().Get("Location") != "/app/" {
		t.Fatalf("/app: %d %v", r.Code, r.Header())
	}
	if r := get(h, "GET", "/app/../../etc/passwd", nil); r.Code == 200 && r.Body.String() != "<html>web</html>" {
		t.Fatalf("saiu da pasta: %q", r.Body.String())
	}
	if r := get(h, "POST", "/app/", nil); r.Code != 405 {
		t.Fatalf("POST em /app/: %d", r.Code)
	}
	if r := get(h, "GET", "/health", nil); r.Code != 200 || r.Body.String() != "ok" {
		t.Fatalf("health: %d", r.Code)
	}
}

func TestSemWebDirNaoServeApp(t *testing.T) {
	k := testkit.New(t)
	h := New(k.Deps)
	if r := get(h, "GET", "/app/", nil); r.Body.String() == "<html>web</html>" {
		t.Fatal("serviu o web sem --web-dir")
	}
}

func TestCORSNasTresAPIs(t *testing.T) {
	k := testkit.New(t)
	k.Config.CORSOrigins = []string{"https://app.exemplo.com"}
	h := New(k.Deps)
	ok := map[string]string{"Origin": "https://app.exemplo.com"}

	// uma rota de cada API (Jellyfin, Subsonic, RomM, própria)
	for _, url := range []string{"/cinema/System/Info/Public", "/music/rest/ping?f=json", "/games/api/heartbeat", "/api/v1/info"} {
		r := get(h, "GET", url, ok)
		if got := r.Header().Get("Access-Control-Allow-Origin"); got != "https://app.exemplo.com" {
			t.Errorf("%s: ACAO = %q (status %d)", url, got, r.Code)
		}
		if n := len(r.Header().Values("Access-Control-Allow-Origin")); n != 1 {
			t.Errorf("%s: %d cabeçalhos ACAO", url, n)
		}
	}

	// origem de fora não recebe nada, nem o * que o Jellyfin punha
	for _, url := range []string{"/cinema/System/Info/Public", "/api/v1/info", "/music/rest/ping?f=json"} {
		r := get(h, "GET", url, map[string]string{"Origin": "https://outro.exemplo.com"})
		if got := r.Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("%s: origem de fora recebeu ACAO %q", url, got)
		}
	}

	// preflight
	r := get(h, "OPTIONS", "/music/rest/getAlbumList2", map[string]string{
		"Origin": "https://app.exemplo.com", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization",
	})
	if r.Code != 204 || r.Header().Get("Access-Control-Allow-Origin") != "https://app.exemplo.com" ||
		r.Header().Get("Access-Control-Allow-Headers") != "authorization" {
		t.Fatalf("preflight: %d %v", r.Code, r.Header())
	}
	r = get(h, "OPTIONS", "/music/rest/ping", map[string]string{"Origin": "https://outro.exemplo.com", "Access-Control-Request-Method": "GET"})
	if r.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("preflight de origem de fora liberado: %v", r.Header())
	}
}

func TestCORSAsterisco(t *testing.T) {
	k := testkit.New(t)
	k.Config.CORSOrigins = []string{"*"}
	r := get(New(k.Deps), "GET", "/music/rest/ping?f=json", map[string]string{"Origin": "https://qualquer.exemplo.com"})
	if r.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("ACAO = %q", r.Header().Get("Access-Control-Allow-Origin"))
	}
}

// O app desktop abre o web na janela do Wails: origem liberada mesmo sem
// --cors-origin, e sem mudar o que outras origens recebem.
func TestCORSAppDesktop(t *testing.T) {
	k := testkit.New(t)
	h := New(k.Deps)
	for _, origin := range []string{"wails://wails", "http://wails.localhost"} {
		for _, url := range []string{"/cinema/System/Info/Public", "/music/rest/ping?f=json", "/games/api/heartbeat", "/api/v1/info"} {
			r := get(h, "GET", url, map[string]string{"Origin": origin})
			if got := r.Header().Get("Access-Control-Allow-Origin"); got != origin {
				t.Errorf("%s %s: ACAO = %q (status %d)", origin, url, got, r.Code)
			}
			if n := len(r.Header().Values("Access-Control-Allow-Origin")); n != 1 {
				t.Errorf("%s %s: %d cabeçalhos ACAO", origin, url, n)
			}
		}
		r := get(h, "OPTIONS", "/games/api/roms", map[string]string{
			"Origin": origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization",
		})
		if r.Code != 204 || r.Header().Get("Access-Control-Allow-Origin") != origin {
			t.Fatalf("preflight %s: %d %v", origin, r.Code, r.Header())
		}
	}
	// sem lista, site de fora segue como antes: o RomM não responde CORS
	if r := get(h, "GET", "/games/api/heartbeat", map[string]string{"Origin": "https://outro.exemplo.com"}); r.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("origem de fora ganhou CORS no RomM")
	}
	// com lista, o app desktop continua liberado
	k.Config.CORSOrigins = []string{"https://app.exemplo.com"}
	if r := get(New(k.Deps), "GET", "/music/rest/ping?f=json", map[string]string{"Origin": "wails://wails"}); r.Header().Get("Access-Control-Allow-Origin") != "wails://wails" {
		t.Fatalf("com lista: ACAO = %q", r.Header().Get("Access-Control-Allow-Origin"))
	}
}

// Uma conta só entra nas três APIs, do jeito que o web faz no login "Arkflix":
// token do Jellyfin, token do RomM e t/s do Subsonic (md5 de senha+sal).
func TestUmaContaEntraNasTresAPIs(t *testing.T) {
	k := testkit.New(t)
	h := New(k.Deps)
	do := func(method, url, body string, hdr map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, url, strings.NewReader(body))
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	jf := do("POST", "/cinema/Users/AuthenticateByName", `{"Username":"`+testkit.User+`","Pw":"`+testkit.UserPass+`"}`, map[string]string{
		"Content-Type":  "application/json",
		"Authorization": `MediaBrowser Client="web", Device="teste", DeviceId="d1", Version="1"`,
	})
	var jfBody struct{ AccessToken string }
	if err := json.Unmarshal(jf.Body.Bytes(), &jfBody); jf.Code != 200 || err != nil || jfBody.AccessToken == "" {
		t.Fatalf("jellyfin: %d %s", jf.Code, jf.Body.String())
	}

	form := url.Values{"grant_type": {"password"}, "username": {testkit.User}, "password": {testkit.UserPass}, "scope": {"me.read"}}
	rm := do("POST", "/games/api/token", form.Encode(), map[string]string{"Content-Type": "application/x-www-form-urlencoded"})
	var rmBody struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(rm.Body.Bytes(), &rmBody); rm.Code != 200 || err != nil || rmBody.AccessToken == "" {
		t.Fatalf("romm: %d %s", rm.Code, rm.Body.String())
	}

	salt := "abc123def456"
	sum := md5.Sum([]byte(testkit.UserPass + salt))
	q := url.Values{"u": {testkit.User}, "t": {hex.EncodeToString(sum[:])}, "s": {salt}, "v": {"1.16.1"}, "c": {"teste"}, "f": {"json"}}
	sb := do("GET", "/music/rest/ping?"+q.Encode(), "", nil)
	if sb.Code != 200 || !strings.Contains(sb.Body.String(), `"status":"ok"`) {
		t.Fatalf("subsonic: %d %s", sb.Code, sb.Body.String())
	}
	q.Set("t", "00000000000000000000000000000000")
	bad := do("GET", "/music/rest/ping?"+q.Encode(), "", nil)
	if !strings.Contains(bad.Body.String(), `"status":"failed"`) {
		t.Fatalf("token errado passou: %s", bad.Body.String())
	}
}

// A rota do web casa /APP/ sem diferenciar maiúsculas (como os serviços):
// o arquivo também tem de sair, não 404.
func TestServeWebPrefixoMaiusculo(t *testing.T) {
	k := testkit.New(t)
	k.Config.WebDir = webDir(t)
	h := New(k.Deps)
	if r := get(h, "GET", "/APP/assets/app.js", nil); r.Code != 200 || r.Body.String() != "console.log(1)" {
		t.Fatalf("asset em /APP/: %d %q", r.Code, r.Body.String())
	}
	if r := get(h, "GET", "/App/", nil); r.Code != 200 || r.Body.String() != "<html>web</html>" {
		t.Fatalf("index em /App/: %d %q", r.Code, r.Body.String())
	}
	if r := get(h, "GET", "/APP", nil); r.Code != 301 || r.Header().Get("Location") != "/app/" {
		t.Fatalf("/APP: %d %v", r.Code, r.Header())
	}
}
