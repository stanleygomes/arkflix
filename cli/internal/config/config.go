// Package config é o arquivo da CLI (~/.config/arkflix/cli.json): a conexão
// SSH e as pastas de quem usa. Fica só na máquina, nunca no repo.
package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Config: tudo que é da máquina de quem usa.
type Config struct {
	// SSH: destino do ssh/rsync, um Host do ~/.ssh/config ou user@host;
	// "local" = a CLI roda no próprio servidor.
	SSH string `json:"ssh"`
	// RemoteMedia: pasta da mídia no servidor (com musicas/, Movies/, Shows/,
	// jogos/ e saves/ dentro).
	RemoteMedia string `json:"remote_media"`
	// RemoteSudo: escreve no servidor com `sudo rsync` (a mídia é de outro usuário).
	RemoteSudo bool `json:"remote_sudo"`
	// MediaRoot: raiz do HD externo (opcional: sem ele, library/convert/sync não rodam).
	MediaRoot string `json:"media_root,omitempty"`
	// GamesInbox: pasta padrão do `games` (opcional).
	GamesInbox string `json:"games_inbox,omitempty"`
	// MountDir: onde o `mount` põe os jogos do servidor (padrão ~/Games/arkflix).
	MountDir string `json:"mount_dir,omitempty"`
	// Health: endereços que o `health` confere (ex.: https://<servidor>/health).
	Health []string `json:"health,omitempty"`
	// ServerContainer: contêiner do arkflix-server, pro scan depois de enviar
	// ("none" = sem scan; ele também escaneia sozinho de hora em hora).
	ServerContainer string `json:"server_container,omitempty"`
	// ServerDir: onde o `server up` instala (compose.yml, Caddyfile, server.env).
	ServerDir string `json:"server_dir,omitempty"`
	// RommContainer: contêiner de um RomM antigo ao lado (vazio = sem RomM).
	RommContainer string `json:"romm_container,omitempty"`
}

const (
	DefaultRemoteMedia = "/var/media"
	DefaultContainer   = "arkflix-server"
	DefaultServerDir   = "/opt/arkflix"
)

// Default: o ponto de partida do assistente.
func Default() *Config {
	return &Config{RemoteMedia: DefaultRemoteMedia, RemoteSudo: true, ServerContainer: DefaultContainer}
}

// Keys: o que o `config set` aceita, com a explicação de cada um.
var Keys = map[string]string{
	"ssh":              "servidor SSH (Host do ~/.ssh/config, user@host ou local)",
	"remote_media":     "pasta da mídia no servidor",
	"remote_sudo":      "escrever no servidor com sudo (sim/não)",
	"media_root":       "pasta do HD externo (vazio = sem HD)",
	"games_inbox":      "pasta padrão do `games`",
	"mount_dir":        "onde o `mount` põe os jogos",
	"health":           "endereços do `health`, separados por vírgula",
	"server_container": "contêiner do arkflix-server pro scan (none = sem scan)",
	"romm_container":   "contêiner de um RomM antigo (vazio = sem RomM)",
	"server_dir":       "onde o `server up` instala no servidor (padrão /opt/arkflix)",
}

// SortedKeys: as chaves em ordem alfabética (help e autocompletar).
func SortedKeys() []string {
	keys := make([]string, 0, len(Keys))
	for k := range Keys {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// Path: $ARKFLIX_CLI_CONFIG ou <config do usuário>/arkflix/cli.json.
func Path() string {
	if p := os.Getenv("ARKFLIX_CLI_CONFIG"); p != "" {
		return p
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		home, _ := os.UserHomeDir()
		dir = filepath.Join(home, ".config")
	}
	return filepath.Join(dir, "arkflix", "cli.json")
}

// Load lê o arquivo (os.ErrNotExist se ainda não existe).
func Load(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	c := Default()
	if err := json.Unmarshal(data, c); err != nil {
		return nil, fmt.Errorf("%s inválido: %w", path, err)
	}
	if c.RemoteMedia == "" {
		c.RemoteMedia = DefaultRemoteMedia
	}
	c.MediaRoot = ExpandHome(c.MediaRoot)
	c.GamesInbox = ExpandHome(c.GamesInbox)
	c.MountDir = ExpandHome(c.MountDir)
	return c, nil
}

// Save grava de uma vez (arquivo temporário + rename), legível só pelo dono.
func Save(path string, c *Config) error {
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

// Set troca um valor pela chave (a do `config set`).
func (c *Config) Set(key, value string) error {
	switch key {
	case "ssh":
		c.SSH = value
	case "remote_media":
		c.RemoteMedia = strings.TrimRight(value, "/")
	case "remote_sudo":
		switch strings.ToLower(value) {
		case "sim", "s", "yes", "y", "true", "1":
			c.RemoteSudo = true
		case "não", "nao", "n", "no", "false", "0":
			c.RemoteSudo = false
		default:
			return fmt.Errorf("remote_sudo aceita sim ou não")
		}
	case "media_root":
		c.MediaRoot = ExpandHome(value)
	case "games_inbox":
		c.GamesInbox = ExpandHome(value)
	case "mount_dir":
		c.MountDir = ExpandHome(value)
	case "health":
		c.Health = SplitList(value)
	case "server_container":
		c.ServerContainer = value
	case "romm_container":
		c.RommContainer = value
	case "server_dir":
		c.ServerDir = strings.TrimRight(value, "/")
	default:
		return fmt.Errorf("chave desconhecida: %s (arkflix config set --help)", key)
	}
	return nil
}

// Dir: a pasta do servidor instalado.
func (c *Config) Dir() string {
	if c.ServerDir == "" {
		return DefaultServerDir
	}
	return c.ServerDir
}

// ScanContainer: o contêiner do arkflix-server, ou "" se o scan está desligado.
func (c *Config) ScanContainer() string {
	if c.ServerContainer == "none" {
		return ""
	}
	return c.ServerContainer
}

// ExpandHome troca o ~ do começo pela home.
func ExpandHome(p string) string {
	if p == "~" || strings.HasPrefix(p, "~/") {
		home, _ := os.UserHomeDir()
		return filepath.Join(home, strings.TrimPrefix(p, "~"))
	}
	return p
}

// SplitList: "a, b,,c" -> [a b c].
func SplitList(v string) []string {
	var out []string
	for _, item := range strings.Split(v, ",") {
		if item = strings.TrimSpace(item); item != "" {
			out = append(out, item)
		}
	}
	return out
}
