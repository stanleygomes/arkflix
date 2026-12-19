// Package stack gera os arquivos do servidor (compose.yml e Caddyfile) que o
// `arkflix server up` instala. O que é da máquina (domínio, pastas, senha)
// entra por Options, nunca no repo.
package stack

import (
	"bytes"
	"crypto/rand"
	"embed"
	"encoding/base64"
	"fmt"
	"regexp"
	"strings"
	"text/template"
)

//go:embed compose.yml.tmpl Caddyfile.tmpl
var files embed.FS

// Repo: de onde o `server up` builda a imagem (sem clone: o Docker busca o git).
const Repo = "https://github.com/stanleygomes/arkflix.git"

// LocalImage: a imagem buildada no próprio servidor.
const LocalImage = "arkflix-server:local"

// Options: o que muda de um servidor pro outro.
type Options struct {
	Dir      string // onde ficam compose.yml, Caddyfile e server.env
	Media    string // pasta da mídia (Movies, Shows, musicas, jogos)
	Data     string // banco e caches do arkflix-server
	Domain   string // vazio = sem HTTPS, só a porta
	Email    string // aviso do Let's Encrypt (opcional)
	Port     int    // porta do arkflix-server no host
	Bind     string // "127.0.0.1:" (só local) ou "" (todas as interfaces)
	Image    string // imagem pronta; vazia = builda do Repo
	Ref      string // branch ou tag do Repo pro build
	UID, GID int    // dono da mídia e dos dados
}

// Build: a imagem é buildada no servidor (não veio pronta).
func (o Options) Build() bool { return o.Image == LocalImage }

var domainRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)

// Validate barra o que quebraria o compose ou o Caddyfile.
func (o Options) Validate() error {
	if o.Domain != "" && !domainRe.MatchString(o.Domain) {
		return fmt.Errorf("domínio inválido: %s", o.Domain)
	}
	if strings.ContainsAny(o.Email, " \n{}") {
		return fmt.Errorf("email inválido: %s", o.Email)
	}
	for _, p := range []string{o.Dir, o.Media, o.Data} {
		if !strings.HasPrefix(p, "/") || strings.ContainsAny(p, " \n:\"'") {
			return fmt.Errorf("pasta precisa ser absoluta e sem espaço: %q", p)
		}
	}
	if o.Port < 1 || o.Port > 65535 {
		return fmt.Errorf("porta inválida: %d", o.Port)
	}
	return nil
}

func render(name string, o Options) (string, error) {
	t, err := template.ParseFS(files, name)
	if err != nil {
		return "", err
	}
	var b bytes.Buffer
	err = t.Execute(&b, o)
	return b.String(), err
}

// Compose: o compose.yml do servidor.
func Compose(o Options) (string, error) { return render("compose.yml.tmpl", o) }

// Caddyfile: o proxy HTTPS (só com domínio).
func Caddyfile(o Options) (string, error) { return render("Caddyfile.tmpl", o) }

// Password: senha aleatória de 24 caracteres (sem símbolo, cabe em qualquer campo).
func Password() string {
	b := make([]byte, 18)
	_, _ = rand.Read(b)
	return strings.NewReplacer("+", "x", "/", "y").Replace(base64.StdEncoding.EncodeToString(b))
}

// ServerEnv: o server.env (600) com o admin da primeira subida.
func ServerEnv(user, password, tmdb string) string {
	env := "ARKFLIX_SERVER_ADMIN_USER=" + user + "\nARKFLIX_SERVER_ADMIN_PASSWORD=" + password + "\n"
	if tmdb != "" {
		env += "ARKFLIX_SERVER_TMDB_KEY=" + tmdb + "\n"
	}
	return env
}
