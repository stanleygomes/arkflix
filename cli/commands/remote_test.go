package commands

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
)

// fakeAPI: um arkflix-server de mentira, só com o que os testes chamam.
func fakeAPI(t *testing.T) (*httptest.Server, *[]string) {
	t.Helper()
	var seen []string
	mux := http.NewServeMux()
	auth := func(h http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			seen = append(seen, r.Method+" "+r.URL.RequestURI())
			if r.Header.Get("Authorization") != "Bearer ark_bom" {
				w.WriteHeader(401)
				w.Write([]byte(`{"error":"login necessário"}`))
				return
			}
			h(w, r)
		}
	}
	mux.HandleFunc("GET /api/v1/me", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"id":"u1","name":"admin","admin":true}`))
	}))
	mux.HandleFunc("GET /api/v1/items", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"total":1,"items":[{"id":"i1","kind":"movie","name":"Filme","year":1999}]}`))
	}))
	mux.HandleFunc("GET /api/v1/users", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`[{"id":"u1","name":"admin","admin":true},{"id":"u2","name":"ana","admin":false}]`))
	}))
	mux.HandleFunc("DELETE /api/v1/users/{id}", auth(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	mux.HandleFunc("GET /api/v1/metrics", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"uptimeSeconds":7200,"process":{"heapBytes":2048},"database":{"bytes":4096},
"library":{"counts":{"movie":3},"mediaBytes":1073741824},"users":{"total":2},
"disks":{"data":{"total":100,"free":40}}}`))
	}))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv, &seen
}

// logged: App com credentials.json apontando pro fakeAPI.
func logged(t *testing.T, url, token string) (*app.App, *fake, *strings.Builder, *strings.Builder) {
	t.Helper()
	a, f, out, errb := newApp(t, &config.Config{SSH: "host"})
	raw, _ := json.Marshal(app.Credentials{URL: url, Token: token})
	if err := os.WriteFile(filepath.Join(filepath.Dir(a.CfgPath), "credentials.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ARKFLIX_URL", "")
	t.Setenv("ARKFLIX_TOKEN", "")
	var o, e strings.Builder
	o.WriteString(out.String())
	e.WriteString(errb.String())
	a.Stdout, a.Stderr = &o, &e
	return a, f, &o, &e
}

func TestLoginThroughServerLocalMode(t *testing.T) {
	srv, _ := fakeAPI(t)
	_, port, _ := net.SplitHostPort(strings.TrimPrefix(srv.URL, "http://"))
	a, f, _, _ := newApp(t, &config.Config{SSH: "local", ServerDir: "/opt/ark"})
	t.Setenv("ARKFLIX_URL", "")
	t.Setenv("ARKFLIX_TOKEN", "")
	f.reply = func(args []string) string {
		cmd := strings.Join(args, " ")
		switch {
		case strings.Contains(cmd, "/opt/ark/options.json"):
			return `{"port":` + port + `}`
		case strings.Contains(cmd, "arkflix-server token 'admin'"):
			return "ark_bom\n"
		}
		return ""
	}
	if code := Execute(a, []string{"login", "--json"}); code != 0 {
		t.Fatalf("exit %d", code)
	}
	c, err := a.LoadCredentials()
	if err != nil || c.Token != "ark_bom" || c.URL != "http://127.0.0.1:"+port || c.User != "admin" || !c.Admin {
		t.Fatalf("credentials: %+v %v", c, err)
	}
	st, _ := os.Stat(a.CredentialsPath())
	if st.Mode().Perm() != 0o600 {
		t.Error("credentials.json devia ser 600:", st.Mode())
	}
}

func TestSearchJSONAndQuery(t *testing.T) {
	srv, seen := fakeAPI(t)
	a, _, out, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"media", "search", "matrix", "--kind", "movie", "--json"}); code != 0 {
		t.Fatal("exit", code)
	}
	var res struct{ Total int }
	if err := json.Unmarshal([]byte(out.String()), &res); err != nil || res.Total != 1 {
		t.Fatalf("saída não é o JSON da API: %q", out.String())
	}
	if got := (*seen)[0]; !strings.Contains(got, "q=matrix") || !strings.Contains(got, "kind=movie") {
		t.Error("query:", got)
	}
}

func TestAPIErrorsAsJSON(t *testing.T) {
	srv, _ := fakeAPI(t)
	a, _, out, errb := logged(t, srv.URL, "ark_ruim")
	if code := Execute(a, []string{"whoami", "--json"}); code != app.ExitError {
		t.Fatal("exit", code)
	}
	var e struct {
		Error string
		Exit  int
	}
	if err := json.Unmarshal([]byte(errb.String()), &e); err != nil || !strings.Contains(e.Error, "arkflix login") || e.Exit != 1 {
		t.Fatalf("stderr: %q", errb.String())
	}
	if out.Len() != 0 {
		t.Error("stdout devia ficar vazio no erro")
	}
}

func TestDestructiveNeedsYes(t *testing.T) {
	srv, seen := fakeAPI(t)
	a, _, _, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"users", "rm", "ana"}); code != app.ExitUsage {
		t.Fatal("sem --yes devia ser erro de uso, veio", code)
	}
	if len(*seen) != 0 {
		t.Error("não devia chamar a API sem --yes")
	}
	if code := Execute(a, []string{"users", "rm", "ana", "--yes"}); code != 0 {
		t.Fatal("exit", code)
	}
	if last := (*seen)[len(*seen)-1]; last != "DELETE /api/v1/users/u2" {
		t.Error("apagou pelo id errado:", last)
	}
}

func TestMetricsText(t *testing.T) {
	srv, _ := fakeAPI(t)
	a, _, out, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"metrics"}); code != 0 {
		t.Fatal("exit", code)
	}
	for _, want := range []string{"2 h 0 min", "1.0 GB", "3 movie", "60% usado"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("sem %q:\n%s", want, out.String())
		}
	}
}

func TestNoLogin(t *testing.T) {
	a, _, _, errb := newApp(t, &config.Config{SSH: "host"})
	t.Setenv("ARKFLIX_URL", "")
	t.Setenv("ARKFLIX_TOKEN", "")
	if code := Execute(a, []string{"status"}); code != app.ExitError || !strings.Contains(errb.String(), "arkflix login") {
		t.Fatalf("exit %d: %s", code, errb.String())
	}
}
