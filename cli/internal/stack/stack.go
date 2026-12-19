// Package stack: as opções de um servidor viram o .env do infra/compose.yml
// (que mora no repo, junto com o proxy). O que é da máquina (domínio, pastas,
// senha) só existe no servidor, nunca no repo.
package stack

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Repo: de onde vêm o infra/ e o código do build.
const Repo = "stanleygomes/arkflix"

// LocalImage: a imagem buildada no próprio servidor.
const LocalImage = "arkflix-server:local"

// Source: o tarball do repo na versão pedida (branch ou tag).
func Source(ref string) string { return "https://codeload.github.com/" + Repo + "/tar.gz/" + ref }

// Options: o que muda de um servidor pro outro.
type Options struct {
	Dir      string // server_dir: src/ (o repo), .env, server.env, options.json
	Media    string // pasta da mídia (Movies, Shows, musicas, jogos)
	Data     string // banco, caches e certificados
	Domain   string // vazio = sem HTTPS
	Port     int    // porta HTTP do proxy sem domínio
	Public   bool   // sem domínio: proxy aberto pra rede (senão 127.0.0.1)
	Image    string // imagem pronta; LocalImage = builda do repo
	Ref      string // branch ou tag do repo
	UID, GID int    // dono da mídia e dos dados
}

// WithDefaults completa o que ficou vazio.
func (o Options) WithDefaults() Options {
	if o.Image == "" {
		o.Image = LocalImage
	}
	if o.Ref == "" {
		o.Ref = "master"
	}
	if o.Port == 0 {
		o.Port = 8080
	}
	return o
}

// Build: a imagem é buildada no servidor (não veio pronta).
func (o Options) Build() bool { return o.Image == LocalImage }

var (
	domainRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)
	refRe    = regexp.MustCompile(`^[A-Za-z0-9._/-]+$`)
	imageRe  = regexp.MustCompile(`^[a-z0-9][a-z0-9._/:@-]*$`)
)

// Validate barra o que quebraria o .env, o compose ou o proxy.
func (o Options) Validate() error {
	if o.Domain != "" && !domainRe.MatchString(o.Domain) {
		return fmt.Errorf("domínio inválido: %s", o.Domain)
	}
	for _, p := range []string{o.Dir, o.Media, o.Data} {
		if !strings.HasPrefix(p, "/") || strings.ContainsAny(p, " \n:\"'$`\\") {
			return fmt.Errorf("pasta precisa ser absoluta, sem espaço nem aspas: %q", p)
		}
	}
	if !refRe.MatchString(o.Ref) || strings.Contains(o.Ref, "..") {
		return fmt.Errorf("--ref inválida: %q", o.Ref)
	}
	if !imageRe.MatchString(o.Image) {
		return fmt.Errorf("--image inválida: %q", o.Image)
	}
	if o.Port < 1 || o.Port > 65535 {
		return fmt.Errorf("porta inválida: %d", o.Port)
	}
	return nil
}

// binds: onde o proxy escuta. Com domínio, 80/443 pra todo mundo (o
// Let's Encrypt precisa); sem, a porta HTTP local (ou na rede com Public).
func (o Options) binds() (http, https string) {
	if o.Domain != "" {
		return "80", "443"
	}
	host := "127.0.0.1:"
	if o.Public {
		host = ""
	}
	return host + strconv.Itoa(o.Port), "127.0.0.1:8443"
}

// Env: o .env do infra/compose.yml (sem segredo: esses ficam no server.env).
func (o Options) Env() string {
	site := "http://"
	if o.Domain != "" {
		site = o.Domain
	}
	http, https := o.binds()
	lines := []string{
		"# Gerado pelo `arkflix server up`: rode de novo com outras opções em vez de editar.",
		"ARKFLIX_SITE=" + site,
		"ARKFLIX_HTTP_BIND=" + http,
		"ARKFLIX_HTTPS_BIND=" + https,
		"ARKFLIX_MEDIA=" + o.Media,
		"ARKFLIX_DATA=" + o.Data,
		"ARKFLIX_SECRETS=" + o.Dir + "/server.env",
		"ARKFLIX_IMAGE=" + o.Image,
		"ARKFLIX_UID=" + strconv.Itoa(o.UID),
		"ARKFLIX_GID=" + strconv.Itoa(o.GID),
	}
	return strings.Join(lines, "\n") + "\n"
}

// URL: o endereço do app depois de subir.
func (o Options) URL() string {
	switch {
	case o.Domain != "":
		return "https://" + o.Domain + "/app/"
	case o.Public:
		return fmt.Sprintf("http://<ip-do-servidor>:%d/app/", o.Port)
	}
	return fmt.Sprintf("http://127.0.0.1:%d/app/", o.Port)
}

// Tunnel: o túnel SSH pra abrir o app quando o proxy é só local.
func (o Options) Tunnel() string {
	if o.Domain != "" || o.Public {
		return ""
	}
	return fmt.Sprintf("ssh -L %d:127.0.0.1:%d <servidor>", o.Port, o.Port)
}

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
