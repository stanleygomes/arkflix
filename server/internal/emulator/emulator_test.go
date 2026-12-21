package emulator

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

func TestEmulator(t *testing.T) {
	var hits atomic.Int32
	cdn := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.URL.Path != "/stable/data/loader.js" && r.URL.Path != "/stable/data/cores/nes.data" {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte("conteudo " + r.URL.Path))
	}))
	defer cdn.Close()
	old := Cdn
	Cdn = cdn.URL + "/stable/data/"
	defer func() { Cdn = old }()

	h := New(testkit.New(t).Deps)
	get := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}

	play := get("/play")
	if play.Code != 200 || !strings.Contains(play.Body.String(), "EJS_core") {
		t.Fatalf("página: %d", play.Code)
	}
	if play.Header().Get("Cross-Origin-Opener-Policy") != "same-origin" {
		t.Fatal("sem isolamento da página")
	}

	if w := get("/data/loader.js"); w.Code != 200 || !strings.Contains(w.Body.String(), "loader.js") {
		t.Fatalf("1ª: %d", w.Code)
	}
	if w := get("/data/loader.js"); w.Code != 200 || hits.Load() != 1 {
		t.Fatalf("cache: %d, %d pedidos ao CDN", w.Code, hits.Load())
	}
	if w := get("/data/cores/nes.data"); w.Code != 200 {
		t.Fatalf("subpasta: %d", w.Code)
	}
	if w := get("/data/nao-existe.js"); w.Code != http.StatusBadGateway {
		t.Fatalf("sumido no CDN: %d", w.Code)
	}
	for _, bad := range []string{"/data/../../etc/passwd", "/data/a/../b.js", "/data/", "/data//x.js"} {
		if w := get(bad); w.Code == 200 {
			t.Fatalf("%s devia ser recusado", bad)
		}
	}
	// "?" no caminho (%3F) virava query no CDN: uma cópia nova no disco a cada valor
	before := hits.Load()
	for _, bad := range []string{"/data/loader.js%3Fx=1", "/data/loader.js%23a", "/data/a%20b.js", "/data/cores"} {
		if w := get(bad); w.Code != 404 {
			t.Fatalf("%s devia dar 404, deu %d", bad, w.Code)
		}
	}
	if hits.Load() != before {
		t.Fatal("nome recusado não pode chegar ao CDN")
	}
	if w := get("/outra"); w.Code != 404 {
		t.Fatalf("rota: %d", w.Code)
	}
}
