package admin_test

import (
	"net/url"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

// O que a CLI (e um agente) usa: login com token de API, tokens, busca,
// detalhe e métricas.

type tokenResp struct {
	ID      string `json:"id"`
	Token   string `json:"token"`
	Name    string `json:"name"`
	Current bool   `json:"current"`
	User    struct {
		Name  string `json:"name"`
		Admin bool   `json:"admin"`
	} `json:"user"`
}

func (e *env) login(name, pass string) tokenResp {
	e.t.Helper()
	var out tokenResp
	e.must(201, "POST", "/api/v1/auth/login", "", map[string]any{"username": name, "password": pass, "name": "agente"}, &out)
	return out
}

func TestAPILoginAndTokens(t *testing.T) {
	e := setup(t)
	tk := e.login(testkit.Admin, testkit.AdminPass)
	if !strings.HasPrefix(tk.Token, "ark_") || tk.Name != "agente" || !tk.User.Admin || len(tk.ID) != 12 {
		t.Fatalf("login: %+v", tk)
	}
	bearer := "Bearer " + tk.Token
	var me struct{ Name string }
	e.must(200, "GET", "/api/v1/me", bearer, nil, &me)
	if me.Name != testkit.Admin {
		t.Error(me)
	}
	// o token de API vale nas rotas de admin, não nas APIs compatíveis
	e.must(200, "GET", "/api/v1/users", bearer, nil, nil)
	if code, _ := e.req("GET", "/cinema/Users/Me", bearer, nil, ""); code == 200 {
		t.Error("token de API não devia valer no Jellyfin")
	}

	var other tokenResp
	e.must(201, "POST", "/api/v1/tokens", bearer, map[string]any{"name": "outro"}, &other)
	var list []tokenResp
	e.must(200, "GET", "/api/v1/tokens", bearer, nil, &list)
	if len(list) != 2 || list[0].Token != "" {
		t.Fatalf("lista: %+v", list)
	}
	cur := 0
	for _, l := range list {
		if l.Current {
			cur++
			if l.ID != tk.ID {
				t.Error("current errado")
			}
		}
	}
	if cur != 1 {
		t.Error("current:", cur)
	}

	// outro usuário não revoga o seu
	nina := e.login(testkit.User, testkit.UserPass)
	e.must(404, "DELETE", "/api/v1/tokens/"+other.ID, "Bearer "+nina.Token, nil, nil)
	e.must(204, "DELETE", "/api/v1/tokens/"+other.ID, bearer, nil, nil)
	e.must(401, "GET", "/api/v1/me", "Bearer "+other.Token, nil, nil)
	e.must(204, "DELETE", "/api/v1/tokens/current", bearer, nil, nil)
	e.must(401, "GET", "/api/v1/me", bearer, nil, nil)
	// usuário comum não chega no admin
	e.must(403, "GET", "/api/v1/metrics", "Bearer "+nina.Token, nil, nil)
}

func TestAPILoginGuard(t *testing.T) {
	e := setup(t)
	for range 10 {
		e.must(401, "POST", "/api/v1/auth/login", "", map[string]any{"username": testkit.Admin, "password": "errada"}, nil)
	}
	// bloqueado até com a senha certa
	e.must(429, "POST", "/api/v1/auth/login", "", map[string]any{"username": testkit.Admin, "password": testkit.AdminPass}, nil)
}

func TestAPISearchAndDetail(t *testing.T) {
	e := setup(t)
	var res struct {
		Total int `json:"total"`
		Items []struct {
			ID, Kind, Name string
		} `json:"items"`
	}
	e.must(200, "GET", "/api/v1/items?q=teste", e.nina, nil, &res)
	kinds := map[string]bool{}
	for _, it := range res.Items {
		kinds[it.Kind] = true
	}
	if res.Total == 0 || !kinds["movie"] || !kinds["series"] || kinds["episode"] {
		t.Fatalf("busca: %+v", res)
	}
	e.must(200, "GET", "/api/v1/items?kind=rom&platform=snes", e.nina, nil, &res)
	if res.Total != 2 {
		t.Errorf("roms do snes: %+v", res)
	}
	e.must(200, "GET", "/api/v1/items?parent="+e.ids.Season1, e.nina, nil, &res)
	if res.Total != 2 || res.Items[0].ID != e.ids.Ep1 {
		t.Errorf("filhos da temporada: %+v", res)
	}
	e.must(200, "GET", "/api/v1/items?q=100%25", e.nina, nil, &res)
	if res.Total != 0 {
		t.Error("% devia ser literal")
	}
	e.must(400, "GET", "/api/v1/items?kind=nada", e.nina, nil, nil)
	// sem acento e sem diferenciar maiúscula fora do ASCII
	for _, q := range []string{"serie", "SÉRIE"} {
		e.must(200, "GET", "/api/v1/items?kind=series&q="+url.QueryEscape(q), e.nina, nil, &res)
		if res.Total != 1 || res.Items[0].ID != e.ids.Series {
			t.Errorf("busca %q: %+v", q, res)
		}
	}

	var det map[string]any
	e.must(200, "GET", "/api/v1/items/"+e.ids.Series, e.nina, nil, &det)
	if det["children"].(float64) != 2 || det["path"] != nil {
		t.Errorf("detalhe (usuário): %v", det)
	}
	e.must(200, "GET", "/api/v1/items/"+e.ids.MovieBig, e.admin, nil, &det)
	if p, _ := det["path"].(string); p == "" {
		t.Errorf("admin vê o caminho: %v", det)
	}
	e.must(404, "GET", "/api/v1/items/ffffffffffffffffffffffffffffffff", e.nina, nil, nil)
}

func TestAPIMetrics(t *testing.T) {
	e := setup(t)
	var m struct {
		Version  string `json:"version"`
		Disks    map[string]struct{ Total, Free uint64 }
		Library  struct{ Counts map[string]int }
		Users    struct{ Total int }
		Database struct{ Bytes int64 }
	}
	e.must(200, "GET", "/api/v1/metrics", e.admin, nil, &m)
	if m.Library.Counts["movie"] != 3 || m.Users.Total != 2 || m.Database.Bytes == 0 {
		t.Errorf("métricas: %+v", m)
	}
	if d, ok := m.Disks["data"]; !ok || d.Total == 0 {
		t.Errorf("disco: %+v", m.Disks)
	}

	var full struct {
		Library struct {
			BytesByKind    map[string]int64 `json:"bytesByKind"`
			BytesByLibrary map[string]int64 `json:"bytesByLibrary"`
			Largest        map[string][]struct {
				ID    string
				Bytes int64
			} `json:"largest"`
		}
		Folders []struct {
			Name  string
			Bytes int64
			Files int64
		} `json:"folders"`
	}
	e.must(200, "GET", "/api/v1/metrics", e.admin, nil, &full)
	if full.Folders != nil {
		t.Error("sem ?disk=1 não mede as pastas")
	}
	lib := full.Library
	if lib.BytesByKind["movie"] == 0 || lib.BytesByLibrary["movies"] != lib.BytesByKind["movie"] {
		t.Errorf("bytes por tipo: %+v", lib)
	}
	if s := lib.Largest["series"]; len(s) != 1 || s[0].ID != e.ids.Series || s[0].Bytes == 0 {
		t.Errorf("maiores séries: %+v", lib.Largest)
	}
	if len(lib.Largest["movies"]) != 3 || len(lib.Largest["platforms"]) == 0 {
		t.Errorf("maiores: %+v", lib.Largest)
	}
	e.must(200, "GET", "/api/v1/metrics?disk=1", e.admin, nil, &full)
	got := map[string]int64{}
	for _, f := range full.Folders {
		got[f.Name] = f.Files
	}
	if got["movies"] == 0 || got["music"] == 0 {
		t.Errorf("pastas: %+v", full.Folders)
	}
}
