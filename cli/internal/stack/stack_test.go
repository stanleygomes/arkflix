package stack

import (
	"strings"
	"testing"
)

func opts() Options {
	return Options{Dir: "/opt/arkflix", Media: "/var/media", Data: "/var/lib/arkflix", Port: 8097,
		Bind: "127.0.0.1:", Image: LocalImage, Ref: "master", UID: 1000, GID: 1000}
}

func TestComposeWithoutDomain(t *testing.T) {
	out, err := Compose(opts())
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"127.0.0.1:8097:8097"`, "pull_policy: never", "- /var/media:/media", `user: "1000:1000"`, "cap_drop: [ALL]"} {
		if !strings.Contains(out, want) {
			t.Errorf("compose sem %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "caddy") {
		t.Error("sem domínio, sem Caddy")
	}
}

func TestComposeWithDomain(t *testing.T) {
	o := opts()
	o.Domain, o.Email, o.Bind, o.Image = "midia.exemplo.com", "eu@exemplo.com", "", "ghcr.io/x/arkflix:v1"
	out, _ := Compose(o)
	caddy, _ := Caddyfile(o)
	if !strings.Contains(out, "caddy:2.11.9-alpine") || !strings.Contains(out, `"127.0.0.1:8097:8097"`) || !strings.Contains(out, "pull_policy: missing") {
		t.Errorf("compose com domínio:\n%s", out)
	}
	if !strings.Contains(caddy, "midia.exemplo.com {") || !strings.Contains(caddy, "email eu@exemplo.com") {
		t.Errorf("Caddyfile:\n%s", caddy)
	}
}

func TestValidate(t *testing.T) {
	bad := []func(*Options){
		func(o *Options) { o.Domain = "x y" },
		func(o *Options) { o.Domain = "sem-ponto" },
		func(o *Options) { o.Email = "a}b" },
		func(o *Options) { o.Media = "relativo" },
		func(o *Options) { o.Data = "/com espaço" },
		func(o *Options) { o.Port = 0 },
	}
	for i, f := range bad {
		o := opts()
		f(&o)
		if o.Validate() == nil {
			t.Errorf("caso %d devia falhar", i)
		}
	}
	if err := opts().Validate(); err != nil {
		t.Error(err)
	}
}

func TestPasswordAndEnv(t *testing.T) {
	p := Password()
	if len(p) != 24 || strings.ContainsAny(p, "+/=") || p == Password() {
		t.Errorf("senha %q", p)
	}
	if env := ServerEnv("admin", "x", "k"); !strings.Contains(env, "ARKFLIX_SERVER_TMDB_KEY=k") {
		t.Error(env)
	}
}
