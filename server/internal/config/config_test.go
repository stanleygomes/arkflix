package config

import (
	"flag"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestCORSOrigins(t *testing.T) {
	t.Setenv("ARKFLIX_SERVER_CORS_ORIGINS", "https://a.exemplo.com, https://b.exemplo.com/")
	fs := flag.NewFlagSet("t", flag.ContinueOnError)
	c := Flags(fs)
	if err := fs.Parse([]string{"--cors-origin", "https://c.exemplo.com", "--cors-origin=https://d.exemplo.com,*"}); err != nil {
		t.Fatal(err)
	}
	want := []string{"https://a.exemplo.com", "https://b.exemplo.com", "https://c.exemplo.com", "https://d.exemplo.com", "*"}
	if !reflect.DeepEqual(c.CORSOrigins, want) {
		t.Fatalf("origens = %v, queria %v", c.CORSOrigins, want)
	}
}

func TestWebDirPrecisaDeIndex(t *testing.T) {
	dir := t.TempDir()
	c := &Config{Data: filepath.Join(dir, "d"), WebDir: dir}
	if err := c.Check(); err == nil {
		t.Fatal("aceitou --web-dir sem index.html")
	}
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := c.Check(); err != nil {
		t.Fatal(err)
	}
}
