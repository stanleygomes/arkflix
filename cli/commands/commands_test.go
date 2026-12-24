package commands

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
)

// fake grava o que seria executado e nunca roda nada (reply responde o Output).
type fake struct {
	calls  [][]string
	reply  func(args []string) string
	code   int                      // exit code do Run
	fail   func(args []string) bool // Output que falha
	stdins []string                 // o que cada Output recebeu na entrada
}

func (f *fake) Run(args ...string) (int, error) {
	f.calls = append(f.calls, args)
	return f.code, nil
}

func (f *fake) Output(in io.Reader, args ...string) (string, error) {
	f.calls = append(f.calls, args)
	if in != nil {
		b, _ := io.ReadAll(in)
		f.stdins = append(f.stdins, string(b))
	}
	if f.fail != nil && f.fail(args) {
		return "", errors.New("falhou")
	}
	if f.reply != nil {
		return f.reply(args), nil
	}
	return "", nil
}

func (f *fake) LookPath(name string) (string, error) { return "/usr/bin/" + name, nil }

func newApp(t *testing.T, c *config.Config) (*app.App, *fake, *bytes.Buffer, *bytes.Buffer) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "cli.json")
	if c != nil {
		if err := config.Save(path, c); err != nil {
			t.Fatal(err)
		}
	}
	f := &fake{}
	var out, errb bytes.Buffer
	return &app.App{CfgPath: path, Stdin: strings.NewReader(""), Stdout: &out, Stderr: &errb, Exec: f, Version: "test"}, f, &out, &errb
}

func TestHandles(t *testing.T) {
	for args, want := range map[string]bool{"": false, "--web": false, "sync": true, "help": true, "config show": true, "nada": false} {
		if got := Handles(strings.Fields(args)); got != want {
			t.Errorf("Handles(%q) = %v", args, got)
		}
	}
}

func TestHelpShowsGroupsAndConfigState(t *testing.T) {
	a, _, out, _ := newApp(t, nil)
	if code := Execute(a, []string{"help"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	for _, want := range []string{"Acervo no HD", "Sincronizar com o servidor", "server", "sync", "ainda não configurado"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("help sem %q:\n%s", want, out)
		}
	}
	if strings.Contains(out.String(), "abre o app") {
		t.Error("CLI sozinha não abre app")
	}
}

func TestNeedsConfigOutsideTerminal(t *testing.T) {
	a, f, _, errb := newApp(t, nil)
	if code := Execute(a, []string{"sync"}); code != app.ExitError || !strings.Contains(errb.String(), "arkflix config") {
		t.Fatalf("exit %d: %s", code, errb)
	}
	if len(f.calls) != 0 {
		t.Errorf("não devia rodar nada: %v", f.calls)
	}
}

func TestUsageErrors(t *testing.T) {
	a, _, _, errb := newApp(t, config.Default())
	if code := Execute(a, []string{"sync", "--nada"}); code != app.ExitUsage {
		t.Errorf("flag desconhecida: exit %d %s", code, errb)
	}
	if code := Execute(a, []string{"config", "set", "remote_sudo", "talvez"}); code != app.ExitUsage {
		t.Errorf("valor inválido: exit %d", code)
	}
	if code := Execute(a, []string{"media", "upload", "x.mkv"}); code != app.ExitUsage {
		t.Errorf("flag obrigatória faltando: exit %d %s", code, errb)
	}
}

func TestConfigSet(t *testing.T) {
	a, _, out, _ := newApp(t, nil)
	if code := Execute(a, []string{"config", "set", "ssh", "meuservidor"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	c, err := config.Load(a.CfgPath)
	if err != nil || c.SSH != "meuservidor" || !strings.Contains(out.String(), "ssh") {
		t.Fatalf("%+v %v %s", c, err, out)
	}
}

func TestSyncDryRunBuildsRsync(t *testing.T) {
	hd := t.TempDir()
	os.MkdirAll(filepath.Join(hd, "arkflix-movies-and-shows", "Movies"), 0o755)
	c := config.Default()
	c.SSH, c.MediaRoot = "meuservidor", hd
	a, f, out, _ := newApp(t, c)
	if code := Execute(a, []string{"sync", "--only", "movies", "--dry-run"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	var rsync []string
	for _, call := range f.calls {
		if call[0] == "rsync" {
			rsync = call
		}
	}
	joined := strings.Join(rsync, " ")
	for _, want := range []string{"--dry-run", "--update", "--rsync-path=sudo rsync", "meuservidor:/var/media/Movies/"} {
		if !strings.Contains(joined, want) {
			t.Errorf("rsync sem %q: %s", want, joined)
		}
	}
	if strings.Contains(joined, "--delete") {
		t.Error("sync nunca apaga")
	}
	if !strings.Contains(out.String(), "dry-run") {
		t.Errorf("resumo: %s", out)
	}
}

func TestLocalModeSkipsSSH(t *testing.T) {
	c := config.Default()
	c.SSH, c.RemoteSudo = app.Local, false
	a, _, _, _ := newApp(t, c)
	a.Config()
	if a.Remote("/x") != "/x" || app.ShellArgs(app.Local, "true")[0] != "sh" {
		t.Error("modo local não usa ssh")
	}
	if args := a.RsyncArgs(false, false, "-a"); args[0] != "rsync" {
		t.Errorf("sem sudo: %v", args)
	}
}

func TestServerLogsFallsBackToContainer(t *testing.T) {
	c := config.Default()
	c.SSH = "meuservidor"
	a, f, _, _ := newApp(t, c)
	if code := Execute(a, []string{"server", "logs", "--lines", "20"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	joined := strings.Join(f.calls[len(f.calls)-1], " ")
	for _, want := range []string{"/.env", "compose", "logs --tail 20", "docker logs --tail 20 'arkflix-server'"} {
		if !strings.Contains(joined, want) {
			t.Errorf("logs sem %q: %s", want, joined)
		}
	}
}

func TestServerLogsFailureExitCode(t *testing.T) {
	c := config.Default()
	c.SSH = "meuservidor"
	a, f, _, errb := newApp(t, c)
	f.code = 1
	if code := Execute(a, []string{"server", "logs"}); code != app.ExitError {
		t.Fatalf("log que falhou devia sair 1, veio %d: %s", code, errb)
	}
}

func TestServerLogsFallbackUsesConfiguredContainer(t *testing.T) {
	c := config.Default()
	c.SSH, c.ServerContainer = "meuservidor", "media-server"
	a, f, _, _ := newApp(t, c)
	if code := Execute(a, []string{"server", "logs"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	if joined := strings.Join(f.calls[len(f.calls)-1], " "); !strings.Contains(joined, "docker logs --tail 100 'media-server'") {
		t.Errorf("fallback sem o contêiner da config: %s", joined)
	}
}

func TestServerUsersAndPasswordUseConfiguredContainer(t *testing.T) {
	c := config.Default()
	c.SSH, c.ServerContainer = "meuservidor", "media-server"
	a, f, _, _ := newApp(t, c)
	if code := Execute(a, []string{"server", "users"}); code != app.ExitOK {
		t.Fatalf("users: exit %d", code)
	}
	if code := Execute(a, []string{"server", "password", "--generate"}); code != app.ExitOK {
		t.Fatalf("password: exit %d", code)
	}
	for _, call := range f.calls {
		if joined := strings.Join(call, " "); !strings.Contains(joined, "'media-server' arkflix-server user") {
			t.Errorf("devia usar o contêiner da config: %s", joined)
		}
	}
}

func TestCorruptConfigIsReported(t *testing.T) {
	a, f, _, errb := newApp(t, nil)
	if err := os.WriteFile(a.CfgPath, []byte("{quebrado"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, args := range [][]string{{"config", "show"}, {"library"}} {
		errb.Reset()
		if code := Execute(a, args); code != app.ExitError || !strings.Contains(errb.String(), "inválido") {
			t.Errorf("%v: exit %d: %s", args, code, errb)
		}
	}
	if len(f.calls) != 0 {
		t.Errorf("não devia rodar nada com a config quebrada: %v", f.calls)
	}
}

// A senha do admin nasce no server.env antes do build: se o resto falhar, ela
// tem que aparecer mesmo assim (na próxima subida o server.env já existe).
func TestServerUpShowsNewPasswordWhenLaterStepFails(t *testing.T) {
	c := config.Default()
	c.SSH = "meuservidor"
	a, f, _, errb := newApp(t, c)
	f.fail = func(args []string) bool { return strings.Contains(strings.Join(args, " "), "test -f") }
	f.code = 1 // o build falha
	if code := Execute(a, []string{"server", "up"}); code != app.ExitError {
		t.Fatalf("exit %d", code)
	}
	pass := ""
	for _, in := range f.stdins {
		if _, after, ok := strings.Cut(in, "ARKFLIX_SERVER_ADMIN_PASSWORD="); ok {
			pass = strings.SplitN(after, "\n", 2)[0]
		}
	}
	if pass == "" || !strings.Contains(errb.String(), pass) {
		t.Errorf("senha %q não apareceu: %s", pass, errb)
	}
}

func TestRemoteServerNeverUsesLocalMusicDir(t *testing.T) {
	media := t.TempDir()
	os.MkdirAll(filepath.Join(media, "musicas"), 0o755)
	c := config.Default()
	c.SSH, c.RemoteMedia = "meuservidor", media
	a, _, _, _ := newApp(t, c)
	if dir := localMusicDir(a); dir != "" {
		t.Errorf("servidor remoto usou a pasta local %s", dir)
	}
	c.SSH = app.Local
	a, _, _, _ = newApp(t, c)
	if dir := localMusicDir(a); dir == "" {
		t.Error("modo local devia usar a pasta direto")
	}
}

// O yt-dlp separa o --ppa como um shell: sem as aspas, a barra de "\\," some e o
// ffmpeg recusa o filtro (música sem capa e imagem solta no servidor).
func TestMusicCoverFilterSurvivesShellSplit(t *testing.T) {
	a, f, _, _ := newApp(t, config.Default())
	if _, err := a.YtDlp("https://music.youtube.com/watch?v=x", "mp3", t.TempDir(), "none", true, ""); err != nil {
		t.Fatal(err)
	}
	args := f.calls[len(f.calls)-1]
	i := slices.Index(args, "--ppa")
	if i < 0 || !strings.HasSuffix(args[i+1], `-vf 'crop=min(iw\,ih):min(iw\,ih)'`) {
		t.Errorf("filtro da capa sem aspas: %q", args)
	}
}

func TestConfigShowEmptySSHSkipsTest(t *testing.T) {
	c := config.Default()
	c.SSH = ""
	a, f, out, _ := newApp(t, c)
	if code := Execute(a, []string{"config", "show"}); code != app.ExitOK {
		t.Fatalf("exit %d", code)
	}
	for _, call := range f.calls {
		if call[0] == "ssh" {
			t.Errorf("sem ssh configurado não devia testar: %v", call)
		}
	}
	if !strings.Contains(out.String(), "não configurado") {
		t.Errorf("painel sem 'não configurado':\n%s", out)
	}
}

func TestUsageHelpPointsToFullCommand(t *testing.T) {
	a, _, _, errb := newApp(t, config.Default())
	if code := Execute(a, []string{"users", "rm"}); code != app.ExitUsage {
		t.Fatalf("exit %d %s", code, errb)
	}
	if !strings.Contains(errb.String(), "Ajuda: arkflix users rm --help") {
		t.Errorf("ajuda devia apontar o subcomando: %s", errb)
	}
}

func TestSyncDryRunCreatesNothing(t *testing.T) {
	hd := t.TempDir()
	c := config.Default()
	c.SSH, c.MediaRoot = "meuservidor", hd
	a, f, _, errb := newApp(t, c)
	if code := Execute(a, []string{"sync", "--only", "games,saves", "--dry-run"}); code != app.ExitOK {
		t.Fatalf("exit %d: %s", code, errb)
	}
	entries, _ := os.ReadDir(hd)
	if len(entries) != 0 {
		t.Errorf("--dry-run criou pastas no HD: %v", entries)
	}
	if !strings.Contains(errb.String(), "criaria "+filepath.Join(hd, "arkflix-games")) {
		t.Errorf("devia dizer o que criaria: %s", errb)
	}
	for _, call := range f.calls {
		if call[0] == "rsync" && !strings.Contains(strings.Join(call, " "), "--dry-run") {
			t.Errorf("rsync sem --dry-run: %v", call)
		}
	}
}

func TestForeignStack(t *testing.T) {
	cases := map[string]string{
		"": "",
		"arkflix-server|arkflix|/opt/arkflix/src": "",
		"arkflix-server|outra|/srv/outra":         `compose "outra"`,
		"arkflix-proxy||":                         "docker run",
	}
	for out, want := range cases {
		err := foreign(out)
		if want == "" && err != nil {
			t.Errorf("%q: não devia recusar: %v", out, err)
		}
		if want != "" && (err == nil || !strings.Contains(err.Error(), want)) {
			t.Errorf("%q: queria erro com %q, veio %v", out, want, err)
		}
	}
}

// Com outro arkflix-server no ar, o server up para antes de criar qualquer
// pasta ou arquivo.
func TestServerUpRefusesOtherInstall(t *testing.T) {
	c := config.Default()
	c.SSH = "meuservidor"
	a, f, _, errb := newApp(t, c)
	f.reply = func(args []string) string {
		if strings.Contains(strings.Join(args, " "), "docker inspect") {
			return "arkflix-server|outra|/srv/outra\n"
		}
		return ""
	}
	if code := Execute(a, []string{"server", "up"}); code != app.ExitError {
		t.Fatalf("exit %d", code)
	}
	if !strings.Contains(errb.String(), `compose "outra"`) {
		t.Errorf("sem o aviso: %s", errb)
	}
	for _, call := range f.calls {
		if j := strings.Join(call, " "); strings.Contains(j, "mkdir") || strings.Contains(j, "install -d") {
			t.Errorf("criou pasta mesmo assim: %s", j)
		}
	}
}
