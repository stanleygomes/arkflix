package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stanleygomes/arkflix/cli"
	"github.com/stanleygomes/arkflix/desktop/internal/emuinstall"
)

// Um emulador falhou e o resto instalou: falha parcial, exit 3 (não 1).
func TestEmulatorsPartialExit3(t *testing.T) {
	dir := t.TempDir()
	sb := &emuinstall.Sandbox{Bin: filepath.Join(dir, "bin"), Cores: filepath.Join(dir, "cores"), Delay: 3}
	old := emuInstaller
	emuInstaller = func() installer { return sb }
	t.Cleanup(func() { emuInstaller = old })
	t.Setenv("ARKFLIX_FAKE_INSTALL_FAIL", "ppsspp")
	if code := cli.Run([]string{"emulators"}, "test", emulatorsCommand); code != 3 {
		t.Fatalf("exit %d, queria 3", code)
	}
	t.Setenv("ARKFLIX_FAKE_INSTALL_FAIL", "all")
	os.RemoveAll(dir)
	if code := cli.Run([]string{"emulators"}, "test", emulatorsCommand); code != 1 {
		t.Fatalf("tudo falhou: exit %d, queria 1", code)
	}
}

// O comando usa os caminhos das configurações do app, não só os padrões.
func TestEmulatorsReadsAppSettings(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	t.Setenv("AppData", filepath.Join(home, "AppData"))
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(cfgDir, "arkflix")
	os.MkdirAll(data, 0o700)
	cores := filepath.Join(home, "meus-cores")
	ra := filepath.Join(home, "bin", "retroarch")
	raw := `{"emulators":{"retroarch":"` + filepath.ToSlash(ra) + `","cores":"` + filepath.ToSlash(cores) + `"}}`
	if err := os.WriteFile(filepath.Join(data, "settings.json"), []byte(raw), 0o600); err != nil {
		t.Fatal(err)
	}
	in := installerFor(appEmulators())
	if filepath.Clean(in.CoresDir) != cores || filepath.Clean(in.Exe["retroarch"]) != ra {
		t.Fatalf("caminhos das configurações: cores %q, exe %v", in.CoresDir, in.Exe)
	}
}
