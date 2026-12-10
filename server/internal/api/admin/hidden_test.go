package admin_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type hiddenList struct {
	Items []struct {
		ID, ItemID, Kind, Name, Library, HiddenBy string
		Paths                                     []string
		HiddenAt                                  *string
	}
	Writable bool
}

func TestHiddenListRestorePurge(t *testing.T) {
	e := setup(t)
	hidden := filepath.Join(e.k.Root, "escondidos")
	e.k.Config.Hidden = hidden
	e.k.Config.Writable = true
	defer e.waitScan()
	exists := func(rel string) bool {
		_, err := os.Stat(filepath.Join(e.k.Root, filepath.FromSlash(rel)))
		return err == nil
	}
	list := func() hiddenList {
		t.Helper()
		var l hiddenList
		e.must(200, "GET", "/api/v1/hidden", e.admin, nil, &l)
		return l
	}

	if len(list().Items) != 0 {
		t.Fatal("nada devia estar escondido")
	}
	e.must(204, "POST", "/api/v1/items/"+e.ids.MovieBig+"/hide", e.admin, nil, nil)
	e.must(204, "POST", "/api/v1/items/"+e.ids.MoviePixel+"/hide", e.admin, nil, nil)

	l := list()
	if len(l.Items) != 2 || !l.Writable {
		t.Fatalf("lista: %+v", l)
	}
	var big int
	for i, h := range l.Items {
		if h.Kind == "" || h.Name == "" || h.HiddenAt == nil || h.HiddenBy == "" || len(h.Paths) == 0 || h.ID == "" {
			t.Fatalf("faltou campo: %+v", h)
		}
		if strings.Contains(h.Paths[0], "Grande Teste") {
			big = i
		}
	}
	if got := l.Items[big].Paths[0]; got != "O Grande Teste (2021)" {
		t.Fatalf("caminho original: %q", got)
	}

	// só admin
	if code, _ := e.req("GET", "/api/v1/hidden", e.nina, nil, ""); code != 403 {
		t.Fatalf("nina listou: %d", code)
	}
	if code, _ := e.req("DELETE", "/api/v1/hidden/"+l.Items[big].ID, e.nina, nil, ""); code != 403 {
		t.Fatalf("nina apagou: %d", code)
	}
	if code, _ := e.req("GET", "/api/v1/hidden", "", nil, ""); code != 401 {
		t.Fatalf("sem login: %d", code)
	}

	// restaurar volta pro lugar e sai da lista
	e.must(204, "POST", "/api/v1/hidden/"+l.Items[big].ID+"/restore", e.admin, nil, nil)
	if !exists("Movies/O Grande Teste (2021)/poster.png") || exists("escondidos/Movies/O Grande Teste (2021)") {
		t.Fatal("não voltou pro lugar")
	}
	if n := len(list().Items); n != 1 {
		t.Fatalf("depois de restaurar: %d", n)
	}
	e.must(404, "POST", "/api/v1/hidden/"+l.Items[big].ID+"/restore", e.admin, nil, nil)

	// apagar de vez remove do disco e da lista
	rest := list().Items[0]
	var arquivo string
	for _, m := range e.hiddenFiles(t) {
		arquivo = m
	}
	if arquivo == "" {
		t.Fatal("arquivo escondido não achado")
	}
	e.must(204, "DELETE", "/api/v1/hidden/"+rest.ID, e.admin, nil, nil)
	if _, err := os.Stat(arquivo); err == nil {
		t.Fatal("arquivo ainda existe")
	}
	if n := len(list().Items); n != 0 {
		t.Fatalf("depois de apagar: %d", n)
	}

	// sem writable, restaurar e apagar recusam (o scan traz o filme restaurado de volta)
	var code int
	for i := 0; i < 100; i++ { // o scan do restaurar roda em segundo plano
		if code, _ = e.req("POST", "/api/v1/items/"+e.ids.MovieBig+"/hide", e.admin, nil, ""); code != 404 {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if code != 204 {
		t.Fatalf("esconder de novo: %d", code)
	}
	id := list().Items[0].ID
	e.k.Config.Writable = false
	e.must(403, "POST", "/api/v1/hidden/"+id+"/restore", e.admin, nil, nil)
	e.must(403, "DELETE", "/api/v1/hidden/"+id, e.admin, nil, nil)
}

// hiddenFiles lista os arquivos dentro de escondidos.
func (e *env) hiddenFiles(t *testing.T) []string {
	var out []string
	_ = filepath.WalkDir(e.k.Config.Hidden, func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			out = append(out, p)
		}
		return nil
	})
	return out
}

func TestOpenAPICobreTodasAsRotas(t *testing.T) {
	e := setup(t)
	var spec struct {
		OpenAPI string
		Paths   map[string]map[string]json.RawMessage
	}
	e.must(200, "GET", "/api/v1/openapi.json", "", nil, &spec)
	if !strings.HasPrefix(spec.OpenAPI, "3.") || len(spec.Paths) == 0 {
		t.Fatalf("spec: %+v", spec)
	}
	// toda operação do OpenAPI existe no servidor (não cai no 404 genérico)
	// e toda rota do servidor está no OpenAPI: o teste bate em cada método e
	// caminho da spec e confere que não é o 404 "não encontrado".
	seen := 0
	for path, ops := range spec.Paths {
		for method := range ops {
			url := "/api/v1" + strings.NewReplacer("{id}", "x", "{itemId}", "x", "{file}", "nao-existe.bin").Replace(path)
			code, raw := e.req(strings.ToUpper(method), url, "", nil, "")
			seen++
			if code == 404 && strings.Contains(string(raw), "não encontrado") && !strings.Contains(path, "{file}") {
				t.Errorf("%s %s está na spec e não no servidor", method, path)
			}
		}
	}
	// e o inverso: rotas conhecidas do servidor presentes na spec
	for _, want := range []string{"/info", "/me", "/hidden", "/hidden/{id}", "/hidden/{id}/restore", "/lists/{id}/order", "/items/{id}/hide", "/openapi.json", "/docs"} {
		if _, ok := spec.Paths[want]; !ok {
			t.Errorf("rota %s fora do OpenAPI", want)
		}
	}
	if seen < 25 {
		t.Fatalf("poucas operações na spec: %d", seen)
	}
}

func TestSwaggerEmbutidoSemCDN(t *testing.T) {
	e := setup(t)
	code, html := e.req("GET", "/api/v1/docs", "", nil, "")
	if code != 200 || !strings.Contains(string(html), "swagger-ui-bundle.js") {
		t.Fatalf("docs: %d", code)
	}
	if strings.Contains(string(html), "//cdn") || strings.Contains(string(html), "unpkg") || strings.Contains(string(html), "https://") {
		t.Fatalf("a página puxa recurso de fora: %s", html)
	}
	for _, f := range []string{"swagger-ui-bundle.js", "swagger-ui.css", "init.js"} {
		if code, raw := e.req("GET", "/api/v1/docs/"+f, "", nil, ""); code != 200 || len(raw) < 50 {
			t.Fatalf("%s: %d (%d bytes)", f, code, len(raw))
		}
	}
	if code, _ := e.req("GET", "/api/v1/docs/..%2Fadmin.go", "", nil, ""); code == 200 {
		t.Fatal("o /docs serviu arquivo de fora")
	}
}
