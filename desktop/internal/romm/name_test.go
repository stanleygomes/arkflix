package romm

import (
	"context"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/fixture"
)

// O nome do RomM vira nome de arquivo daqui: no Windows, ":" abriria um
// fluxo alternativo (ADS) e nomes como CON nem podem ser criados.
func TestLocalName(t *testing.T) {
	cases := []struct{ in, windows string }{
		{"Super Mario World (U) [!].zip", "Super Mario World (U) [!].zip"},
		{"Zelda: A Link to the Past.sfc", "Zelda_ A Link to the Past.sfc"},
		{`a<b>c"d|e?f*g.zip`, "a_b_c_d_e_f_g.zip"},
		{"tab\there.zip", "tab_here.zip"},
		{"Jogo. ", "Jogo"},
		{"Disco...", "Disco"},
		{"CON", "_CON"},
		{"con.zip", "_con.zip"},
		{"LPT1.sfc", "_LPT1.sfc"},
		{"COM9", "_COM9"},
		{"CONSOLE.zip", "CONSOLE.zip"},
		{"COM0.zip", "COM0.zip"},
		{"...", "_"},
	}
	for _, c := range cases {
		got := localName("windows", c.in)
		if got != c.windows {
			t.Errorf("windows %q = %q, queria %q", c.in, got, c.windows)
		}
		if again := localName("windows", got); again != got {
			t.Errorf("windows %q não é estável: %q -> %q", c.in, got, again)
		}
		if other := localName("linux", c.in); other != c.in {
			t.Errorf("linux %q mudou pra %q", c.in, other)
		}
	}
}

// No Windows, o jogo com ":" no nome baixa pro nome limpo (arquivo único e
// cada arquivo de um jogo com vários).
func TestDownloadWindowsName(t *testing.T) {
	old := goos
	goos = "windows"
	t.Cleanup(func() { goos = old })
	fake := fixture.NewFakeRomM()
	srv := httptest.NewServer(fake)
	defer srv.Close()
	c := &Client{Base: srv.URL, Token: "token-do-app"}
	dir := t.TempDir()
	rom := Rom{ID: 1, FsName: "Zelda: Link.zip", Size: 0}
	path, err := c.Download(context.Background(), rom, dir, nil)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(path) != "Zelda_ Link.zip" {
		t.Fatalf("nome local: %s", path)
	}
	if _, err := os.Stat(filepath.Join(dir, "Zelda_ Link.zip")); err != nil {
		t.Fatal(err)
	}
	multi := Rom{ID: 2, FsName: "Disco: 1", Platform: "psx", Multi: true, Files: []File{
		{ID: 22, Name: "Faixa: A.bin", Path: "roms/psx/Disco: 1/Parte: B", Size: 9},
	}}
	path, err = c.Download(context.Background(), multi, dir, nil)
	if err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(dir, "Disco_ 1", "Parte_ B", "Faixa_ A.bin")); err != nil || string(data) != "PSX-DISCO" {
		t.Fatalf("vários arquivos com nome limpo: %s %q %v", path, data, err)
	}
}
