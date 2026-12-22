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

// Liga/desliga pelo ambiente aceita os jeitos de sempre: METADATA=false
// desliga a busca na internet, WRITABLE=yes libera escrever.
func TestEnvBools(t *testing.T) {
	for v, on := range map[string]bool{"0": false, "false": false, "FALSE": false, "no": false, "off": false,
		"1": true, "true": true, "yes": true, "on": true} {
		t.Run(v, func(t *testing.T) {
			t.Setenv("ARKFLIX_SERVER_METADATA", v)
			t.Setenv("ARKFLIX_SERVER_WRITABLE", v)
			c := Flags(flag.NewFlagSet("t", flag.ContinueOnError))
			if c.Metadata != on || c.Writable != on {
				t.Fatalf("%q: metadata=%v writable=%v, queria %v", v, c.Metadata, c.Writable, on)
			}
		})
	}
	c := Flags(flag.NewFlagSet("t", flag.ContinueOnError))
	if !c.Metadata || c.Writable {
		t.Fatalf("padrão: metadata=%v writable=%v", c.Metadata, c.Writable)
	}
}

func TestTrustedProxies(t *testing.T) {
	c := &Config{Data: t.TempDir()}
	if err := c.Check(); err != nil || !reflect.DeepEqual(c.TrustedProxies, DefaultTrustedProxies) {
		t.Fatalf("padrão: %v %v", c.TrustedProxies, err)
	}
	t.Setenv("ARKFLIX_SERVER_TRUSTED_PROXIES", "172.16.0.0/12, 10.0.0.3")
	fs := flag.NewFlagSet("t", flag.ContinueOnError)
	c = Flags(fs)
	if err := fs.Parse([]string{"--data", t.TempDir()}); err != nil {
		t.Fatal(err)
	}
	if err := c.Check(); err != nil || !reflect.DeepEqual(c.TrustedProxies, []string{"172.16.0.0/12", "10.0.0.3"}) {
		t.Fatalf("do ambiente: %v %v", c.TrustedProxies, err)
	}
	c = &Config{Data: t.TempDir(), TrustedProxies: []string{"proxy"}}
	if err := c.Check(); err == nil {
		t.Error("aceitou proxy que não é endereço")
	}
}
