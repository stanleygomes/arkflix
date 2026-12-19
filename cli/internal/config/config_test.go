package config

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestSaveLoadSet(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "cli.json")
	if _, err := Load(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("sem arquivo: %v", err)
	}
	c := Default()
	for k, v := range map[string]string{"ssh": "meuservidor", "remote_media": "/m/", "remote_sudo": "não", "health": "a, ,b"} {
		if err := c.Set(k, v); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Set("remote_sudo", "talvez"); err == nil {
		t.Error("remote_sudo inválido")
	}
	if err := c.Set("chave", "x"); err == nil {
		t.Error("chave desconhecida")
	}
	if err := Save(path, c); err != nil {
		t.Fatal(err)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Errorf("permissão %v", info.Mode().Perm())
	}
	got, err := Load(path)
	if err != nil || got.SSH != "meuservidor" || got.RemoteMedia != "/m" || got.RemoteSudo || len(got.Health) != 2 {
		t.Fatalf("Load = %+v %v", got, err)
	}
	got.ServerContainer = "none"
	if got.ScanContainer() != "" {
		t.Error("none desliga o scan")
	}
	if len(SortedKeys()) != len(Keys) {
		t.Error("SortedKeys")
	}
}
