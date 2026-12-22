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
	mux.HandleFunc("DELETE /api/v1/tokens/{id}", auth(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	mux.HandleFunc("DELETE /api/v1/users/{id}", auth(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	mux.HandleFunc("GET /api/v1/metrics", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"uptimeSeconds":7200,"process":{"heapBytes":2048},"database":{"bytes":4096},
"library":{"counts":{"movie":3},"mediaBytes":1073741824},"users":{"total":2},
"disks":{"data":{"total":100,"free":40}}}`))
	}))
	mux.HandleFunc("GET /api/v1/youtube", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"connected":true,"syncedAt":"","channels":2,"failing":1,"videos":30,"error":"login vencido"}`))
	}))
	mux.HandleFunc("GET /api/v1/youtube/channels", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`[{"id":"UCa","title":"Canal Ação","videos":15},{"id":"UCb","title":"Canal Dois","videos":15}]`))
	}))
	mux.HandleFunc("GET /api/v1/youtube/videos", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"total":1,"items":[{"id":"abcdefghijk","title":"Novo","channel":"Canal Ação","seconds":3723}]}`))
	}))
	mux.HandleFunc("GET /api/v1/youtube/playlists", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`[{"id":"PL1","title":"Ver depois","count":3}]`))
	}))
	mux.HandleFunc("POST /api/v1/youtube/playlists/{id}/videos", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"id":"abcdefghijk","added":true}`))
	}))
	mux.HandleFunc("GET /api/v1/plays", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"items":[{"at":"2026-12-21T17:35:00Z","user":"ana","itemId":"m1","library":"movies","name":"Filme","event":"stop","position":95,"client":"arkflix"},
{"at":"2026-12-21T17:34:00Z","user":"ana","itemId":"t1","library":"music","name":"Johnny Cash — Hurt","event":"start","client":"arkflix-music"}]}`))
	}))
	mux.HandleFunc("PUT /api/v1/youtube/account", auth(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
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

func TestTokensRevokeNeedsYes(t *testing.T) {
	srv, seen := fakeAPI(t)
	a, _, _, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"tokens", "revoke", "t1", "--json"}); code != app.ExitUsage {
		t.Fatal("sem --yes devia ser erro de uso, veio", code)
	}
	if len(*seen) != 0 {
		t.Error("não devia chamar a API sem --yes:", *seen)
	}
	if code := Execute(a, []string{"tokens", "revoke", "t1", "--yes"}); code != 0 {
		t.Fatal("exit", code)
	}
	if last := (*seen)[len(*seen)-1]; last != "DELETE /api/v1/tokens/t1" {
		t.Error("revogou o errado:", last)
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

func TestMetricsTextWithoutLibrary(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"uptimeSeconds":60}`))
	}))
	t.Cleanup(srv.Close)
	a, _, out, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"metrics"}); code != 0 {
		t.Fatal("exit", code)
	}
	if !strings.Contains(out.String(), "1 min") {
		t.Errorf("saída:\n%s", out)
	}
}

func TestScanWaitJSONFailsOnScanError(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/scan", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(202) })
	mux.HandleFunc("GET /api/v1/status", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"scan":{"running":false,"count":0,"error":"pasta fora do ar"}}`))
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	a, _, out, errb := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"scan", "--wait", "--json"}); code != app.ExitError {
		t.Fatalf("scan com erro devia sair 1, veio %d", code)
	}
	if out.Len() != 0 || !strings.Contains(errb.String(), "pasta fora do ar") {
		t.Errorf("stdout %q stderr %q", out, errb)
	}
}

func TestMediaUploadDryRunSendsNothing(t *testing.T) {
	srv, seen := fakeAPI(t)
	a, _, out, errb := logged(t, srv.URL, "ark_bom")
	file := filepath.Join(t.TempDir(), "Filme.mkv")
	os.WriteFile(file, []byte("x"), 0o644)
	if code := Execute(a, []string{"media", "upload", file, "--kind", "movie", "--title", "Filme", "--dry-run", "--json"}); code != 0 {
		t.Fatalf("exit %d: %s", code, errb)
	}
	if len(*seen) != 0 {
		t.Error("dry-run não chama a API:", *seen)
	}
	var res struct {
		DryRun bool              `json:"dryRun"`
		Fields map[string]string `json:"fields"`
		Files  []string          `json:"files"`
	}
	if err := json.Unmarshal([]byte(out.String()), &res); err != nil || !res.DryRun || res.Fields["title"] != "Filme" || len(res.Files) != 1 {
		t.Errorf("saída: %q %v", out, err)
	}
}

func TestPlaysRejectsNegativeFilters(t *testing.T) {
	srv, seen := fakeAPI(t)
	for _, flag := range []string{"--days", "--limit"} {
		a, _, _, _ := logged(t, srv.URL, "ark_bom")
		if code := Execute(a, []string{"plays", flag, "-7", "--json"}); code != app.ExitUsage {
			t.Errorf("%s negativo: exit %d", flag, code)
		}
	}
	if len(*seen) != 0 {
		t.Error("filtro negativo não pode virar o log inteiro:", *seen)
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

func TestYouTube(t *testing.T) {
	srv, seen := fakeAPI(t)
	run := func(want int, args ...string) (string, string) {
		t.Helper()
		a, _, out, errb := logged(t, srv.URL, "ark_bom")
		a.Stdin = strings.NewReader("segredo-do-google\n")
		if code := Execute(a, append([]string{"youtube"}, args...)); code != want {
			t.Fatalf("%v: exit %d, queria %d: %s", args, code, want, errb)
		}
		return out.String(), errb.String()
	}
	if out, _ := run(0); !strings.Contains(out, "login vencido") || !strings.Contains(out, "nunca") {
		t.Errorf("status: %s", out)
	}
	if out, _ := run(0, "videos", "novo", "--channel", "ação", "--days", "2"); !strings.Contains(out, "1:02:03") {
		t.Errorf("vídeos: %s", out)
	}
	last := func() string { return (*seen)[len(*seen)-1] }
	if last() != "GET /api/v1/youtube/videos?channel=UCa&days=2&limit=24&offset=0&q=novo" {
		t.Error("consulta:", last())
	}
	if _, errs := run(2, "videos", "--channel", "canal"); !strings.Contains(errs, "Canal Dois") {
		t.Errorf("nome ambíguo lista as opções: %s", errs)
	}
	run(0, "save", "https://youtu.be/abcdefghijk", "--playlist", "depois")
	if last() != "POST /api/v1/youtube/playlists/PL1/videos" {
		t.Error("salvar:", last())
	}
	run(2, "unsave", "abcdefghijk", "--playlist", "depois")
	run(2, "disconnect")
	if out, errs := run(0, "connect", "--token-stdin", "--json"); strings.Contains(out+errs, "segredo-do-google") {
		t.Error("o token não pode sair na tela")
	}
}

func TestPlaysListsAndFilters(t *testing.T) {
	srv, seen := fakeAPI(t)
	a, _, out, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"plays", "--user", "ana", "--library", "music", "--days", "7", "--limit", "30"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	if last := (*seen)[len(*seen)-1]; last != "GET /api/v1/plays?days=7&library=music&limit=30&user=ana" {
		t.Errorf("chamada: %s", last)
	}
	for _, want := range []string{"Johnny Cash — Hurt", "tocou", "parou em 1:35", "arkflix-music"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("saída sem %q:\n%s", want, out)
		}
	}
}

func TestAPIBadRequestIsUsage(t *testing.T) {
	for status, want := range map[int]int{400: app.ExitUsage, 404: app.ExitError, 500: app.ExitError} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			w.Write([]byte(`{"error":"library inválida: x"}`))
		}))
		a, _, out, errb := logged(t, srv.URL, "ark_bom")
		if code := Execute(a, []string{"plays", "--library", "x", "--json"}); code != want {
			t.Errorf("HTTP %d: exit %d, queria %d", status, code, want)
		}
		var e struct {
			Error string
			Exit  int
		}
		if err := json.Unmarshal([]byte(errb.String()), &e); err != nil || e.Exit != want || !strings.Contains(e.Error, "library inválida") {
			t.Errorf("HTTP %d: stderr %q", status, errb)
		}
		if out.Len() != 0 {
			t.Errorf("HTTP %d: stdout devia ficar vazio", status)
		}
		srv.Close()
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(400)
		w.Write([]byte(`{"error":"library inválida: x"}`))
	}))
	t.Cleanup(srv.Close)
	a, _, _, errb := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"plays", "--library", "x"}); code != app.ExitUsage || !strings.Contains(errb.String(), "arkflix plays --help") {
		t.Errorf("texto: exit %d %s", code, errb)
	}
}

func TestMetricsTextEmptyCounts(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"uptimeSeconds":60,"library":{"counts":{}}}`))
	}))
	t.Cleanup(srv.Close)
	a, _, out, _ := logged(t, srv.URL, "ark_bom")
	if code := Execute(a, []string{"metrics"}); code != 0 {
		t.Fatal("exit", code)
	}
	found := false
	for _, line := range strings.Split(out.String(), "\n") {
		if strings.Contains(line, "itens") {
			found = true
			if !strings.Contains(line, "itens  0") && !strings.Contains(line, " 0 ") {
				t.Errorf("linha itens vazia: %q", line)
			}
		}
	}
	if !found {
		t.Errorf("sem a linha itens:\n%s", out)
	}
}
