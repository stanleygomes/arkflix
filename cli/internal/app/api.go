package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/run"
)

// Credentials: como chegar na API do servidor e com qual token. Mora ao lado
// do cli.json (credentials.json, 600), nunca no repo.
type Credentials struct {
	// URL: endereço direto (https://dominio ou http://127.0.0.1:8080).
	// Vazio = túnel SSH até TunnelPort no servidor da config.
	URL        string `json:"url,omitempty"`
	TunnelPort int    `json:"tunnel_port,omitempty"`
	Token      string `json:"token"`
	User       string `json:"user,omitempty"`
	Admin      bool   `json:"admin,omitempty"`
}

// CredentialsPath: ARKFLIX_CREDENTIALS ou credentials.json ao lado do cli.json.
func (a *App) CredentialsPath() string {
	if p := os.Getenv("ARKFLIX_CREDENTIALS"); p != "" {
		return p
	}
	return filepath.Join(filepath.Dir(a.CfgPath), "credentials.json")
}

// LoadCredentials lê o arquivo (os.ErrNotExist se não houve login).
func (a *App) LoadCredentials() (*Credentials, error) {
	data, err := os.ReadFile(a.CredentialsPath())
	if err != nil {
		return nil, err
	}
	var c Credentials
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, fmt.Errorf("%s inválido: %w", a.CredentialsPath(), err)
	}
	return &c, nil
}

// SaveCredentials grava com 600 (troca atômica).
func (a *App) SaveCredentials(c *Credentials) error {
	path := a.CredentialsPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, append(data, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// Endpoint: onde a API do servidor da config responde, lido das opções da
// última subida (`server up`): domínio = HTTPS direto; sem domínio, a porta
// local do proxy (direto no modo local, por túnel SSH no remoto).
func (a *App) Endpoint() (url string, tunnelPort int, err error) {
	if _, err := a.NeedServer(); err != nil {
		return "", 0, err
	}
	f := a.Config().Dir() + "/options.json"
	// sem sudo interativo: um agente não tem como digitar senha
	out, _ := a.SSH("cat "+run.Quote(f)+" 2>/dev/null || sudo -n cat "+run.Quote(f)+" 2>/dev/null || true", "")
	var o struct {
		Domain string `json:"domain"`
		Port   int    `json:"port"`
	}
	_ = json.Unmarshal([]byte(out), &o)
	if o.Domain != "" {
		return "https://" + o.Domain, 0, nil
	}
	port := o.Port
	if port == 0 {
		port = 8080
	}
	if a.IsLocal() {
		return "http://127.0.0.1:" + strconv.Itoa(port), 0, nil
	}
	return "", port, nil
}

// API: o cliente da API, com o túnel SSH aberto se precisar (close fecha).
// ARKFLIX_URL e ARKFLIX_TOKEN passam por cima do credentials.json (agente
// num contêiner, CI).
func (a *App) API() (*api.Client, func(), error) {
	c, err := a.LoadCredentials()
	if errors.Is(err, os.ErrNotExist) {
		c, err = &Credentials{}, nil
	}
	if err != nil {
		return nil, nil, err
	}
	if v := os.Getenv("ARKFLIX_URL"); v != "" {
		c.URL, c.TunnelPort = v, 0
	}
	if v := os.Getenv("ARKFLIX_TOKEN"); v != "" {
		c.Token = v
	}
	if c.Token == "" {
		return nil, nil, errors.New("sem login no servidor: rode `arkflix login` (ou defina ARKFLIX_TOKEN)")
	}
	return a.Connect(c.URL, c.TunnelPort, c.Token)
}

// Connect: cliente pra um endereço direto ou por túnel até a porta remota.
func (a *App) Connect(url string, tunnelPort int, token string) (*api.Client, func(), error) {
	agent := "arkflix-cli/" + a.Version
	if url != "" {
		return api.New(url, token, agent), func() {}, nil
	}
	if tunnelPort == 0 {
		return nil, nil, errors.New("sem endereço do servidor: rode `arkflix login`")
	}
	if _, err := a.NeedServer(); err != nil {
		return nil, nil, err
	}
	local, stop, err := a.tunnel(tunnelPort)
	if err != nil {
		return nil, nil, err
	}
	return api.New("http://127.0.0.1:"+strconv.Itoa(local), token, agent), stop, nil
}

// tunnel abre `ssh -L` de uma porta livre daqui até 127.0.0.1:<remote> no
// servidor e espera ela responder.
func (a *App) tunnel(remote int) (int, func(), error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, nil, err
	}
	local := l.Addr().(*net.TCPAddr).Port
	l.Close()
	host := a.Config().SSH
	cmd := exec.Command("ssh", "-N", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
		"-o", "ConnectTimeout=10", "-L", fmt.Sprintf("127.0.0.1:%d:127.0.0.1:%d", local, remote), host)
	if err := cmd.Start(); err != nil {
		return 0, nil, fmt.Errorf("túnel ssh: %w", err)
	}
	done := make(chan struct{})
	go func() { cmd.Wait(); close(done) }()
	stop := func() {
		_ = cmd.Process.Kill()
		<-done
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for {
		select {
		case <-done:
			return 0, nil, fmt.Errorf("túnel ssh até %s caiu (o servidor está de pé? arkflix server status)", host)
		case <-ctx.Done():
			stop()
			return 0, nil, fmt.Errorf("túnel ssh até %s não abriu em 15 s", host)
		case <-time.After(150 * time.Millisecond):
		}
		if c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", local), time.Second); err == nil {
			c.Close()
			return local, stop, nil
		}
	}
}

// ServerContainer: o contêiner do arkflix-server da config (server_container),
// ou o nome do infra/compose.yml quando não está configurado ou é "none".
func (a *App) ServerContainer() string {
	if c := a.Config().ServerContainer; c != "" && c != "none" {
		return c
	}
	return "arkflix-server"
}

// ServerToken: token de API criado dentro do servidor (docker exec), sem senha:
// quem entra no servidor por SSH já pode tudo.
func (a *App) ServerToken(user, name string) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	container := a.ServerContainer()
	out, err := a.SSH(a.Sudo()+"docker exec "+run.Quote(container)+" arkflix-server token "+
		run.Quote(user)+" "+run.Quote(name), "")
	if err != nil {
		return "", fmt.Errorf("não criei o token no servidor (usuário %s existe? o contêiner está de pé?): %v", user, err)
	}
	tok := strings.TrimSpace(strings.SplitN(strings.TrimSpace(out), "\n", 2)[0])
	if !strings.HasPrefix(tok, "ark_") {
		return "", fmt.Errorf("o servidor não devolveu um token (versão antiga? rode `arkflix server up`): %s", tok)
	}
	return tok, nil
}
