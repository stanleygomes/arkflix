package romm

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

func TestConsolePhoto(t *testing.T) {
	var hits atomic.Int32
	var buf bytes.Buffer
	png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 8, 6)))
	var ua atomic.Value
	cdn := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		ua.Store(r.Header.Get("User-Agent"))
		if r.URL.Path != "/SNES-Mod1-Console-Set.jpg" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Write(buf.Bytes())
	}))
	defer cdn.Close()
	old := commonsFile
	commonsFile = cdn.URL + "/"
	defer func() { commonsFile = old }()

	h := New(testkit.New(t).Deps)
	get := func(p string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", p, nil))
		return w
	}
	if w := get("/assets/romm/platforms/snes"); w.Code != 200 || w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("1ª: %d %s", w.Code, w.Header().Get("Content-Type"))
	}
	if w := get("/assets/romm/platforms/snes"); w.Code != 200 || hits.Load() != 1 {
		t.Fatalf("cache: %d, %d pedidos", w.Code, hits.Load())
	}
	if u, _ := ua.Load().(string); u == "" || len(u) > 100 {
		t.Fatalf("user-agent: %q", u)
	}
	if w := get("/assets/romm/platforms/desconhecido"); w.Code != 404 {
		t.Fatalf("sem foto no mapa: %d", w.Code)
	}
	if w := get("/assets/romm/platforms/nes"); w.Code != 404 { // o fake não tem este arquivo
		t.Fatalf("falha no Commons: %d", w.Code)
	}
	if w := get("/assets/romm/platforms/nes"); w.Code != 404 || hits.Load() != 2 {
		t.Fatalf("falha recente não insiste: %d, %d pedidos", w.Code, hits.Load())
	}
	if !hasConsolePhoto("PSX") || hasConsolePhoto("xyz") {
		t.Fatal("hasConsolePhoto")
	}
}
