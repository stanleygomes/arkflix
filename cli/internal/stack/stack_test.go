package stack

import (
	"strings"
	"testing"
)

func opts() Options {
	return Options{Dir: "/opt/arkflix", Media: "/var/media", Data: "/var/lib/arkflix", UID: 1000, GID: 1000}.WithDefaults()
}

func TestEnvLocalOnly(t *testing.T) {
	o := opts()
	env := o.Env()
	for _, want := range []string{"ARKFLIX_SITE=http://\n", "ARKFLIX_HTTP_BIND=127.0.0.1:8080\n", "ARKFLIX_HTTPS_BIND=127.0.0.1:8443\n",
		"ARKFLIX_SECRETS=/opt/arkflix/server.env\n", "ARKFLIX_IMAGE=arkflix-server:local\n"} {
		if !strings.Contains(env, want) {
			t.Errorf(".env sem %q:\n%s", want, env)
		}
	}
	if !o.Build() || o.URL() != "http://127.0.0.1:8080/app/" || o.Tunnel() == "" {
		t.Errorf("local: %s %s", o.URL(), o.Tunnel())
	}
}

func TestEnvDomainAndPublic(t *testing.T) {
	o := opts()
	o.Domain = "midia.exemplo.com"
	if env := o.Env(); !strings.Contains(env, "ARKFLIX_SITE=midia.exemplo.com\n") ||
		!strings.Contains(env, "ARKFLIX_HTTP_BIND=80\n") || !strings.Contains(env, "ARKFLIX_HTTPS_BIND=443\n") {
		t.Errorf("domínio:\n%s", env)
	}
	if o.URL() != "https://midia.exemplo.com/app/" || o.Tunnel() != "" {
		t.Error(o.URL())
	}
	p := opts()
	p.Public, p.Port = true, 80
	if env := p.Env(); !strings.Contains(env, "ARKFLIX_HTTP_BIND=80\n") || !strings.Contains(env, "ARKFLIX_HTTPS_BIND=127.0.0.1:8443\n") {
		t.Errorf("public:\n%s", env)
	}
}

func TestValidate(t *testing.T) {
	bad := []func(*Options){
		func(o *Options) { o.Domain = "x y" },
		func(o *Options) { o.Domain = "sem-ponto" },
		func(o *Options) { o.Media = "relativo" },
		func(o *Options) { o.Data = "/com espaço" },
		func(o *Options) { o.Dir = "/a$(x)" },
		func(o *Options) { o.Ref = "../x" },
		func(o *Options) { o.Ref = "a;b" },
		func(o *Options) { o.Image = "X Y" },
		func(o *Options) { o.Port = 70000 },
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
	if !strings.HasSuffix(Source("v1.2.0"), "/tar.gz/v1.2.0") {
		t.Error(Source("v1.2.0"))
	}
}
