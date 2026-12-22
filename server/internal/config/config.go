// Package config junta as opções do servidor: onde ficam os dados dele e
// as pastas de mídia que ele só lê (as mesmas do Jellyfin, Navidrome e RomM).
package config

import (
	"errors"
	"flag"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
)

// Config é lida das flags, com o ambiente (ARKFLIX_SERVER_*) como padrão.
type Config struct {
	Addr string // endereço de escuta (":8097")
	Data string // banco, chave e saves; o único lugar onde o servidor escreve

	Movies string // filmes, um por arquivo ou pasta (/var/media/Movies)
	Shows  string // séries: Série/Temporada 01/S01E02.mkv (/var/media/Shows)
	Music  string // música com tags (/var/media/musicas)
	Games  string // raiz do RomM: roms/<console>/ e bios/<console>/ (/var/media/jogos)

	FFmpeg  string // binário do ffmpeg ("" = sem transcodificação)
	FFprobe string // binário do ffprobe ("" = sem faixas de áudio/legenda)

	Name string // nome que os clientes mostram

	// Writable libera escrever nas pastas de mídia (envio de arquivo e
	// esconder item pelo painel de admin). Desligado = só leitura, o modo
	// de quando o Jellyfin/Navidrome/RomM ainda estão no ar.
	Writable bool
	// Hidden é pra onde "esconder" move um arquivo (mesmo caminho relativo,
	// fora das bibliotecas). Padrão: <pai da pasta de filmes>/escondidos.
	Hidden string

	// Metadados da internet (internal/metadata). Sem chave do TMDB, filmes e
	// séries ficam só com o que tem no disco; capas de jogos (libretro) e de
	// música (MusicBrainz/Cover Art Archive) não pedem chave.
	TMDBKey string
	// OMDBKey liga as notas da crítica (IMDb, Rotten Tomatoes, Metacritic). Vazio = desligado.
	OMDBKey  string
	Metadata bool   // false desliga toda busca na internet
	Language string // idioma dos metadados (pt-BR)

	// App do Google (OAuth, tipo "Web") que liga os canais do YouTube de cada
	// usuário. Sem id e segredo, essa parte fica desligada. YouTubeRedirect é
	// o endereço público de /api/v1/youtube/callback, cadastrado no app.
	YouTubeID, YouTubeSecret, YouTubeRedirect string

	// WebDir é o build do web (index.html + assets): servido em /app/, com
	// fallback pro index.html. Vazio = não serve o web.
	WebDir string
	// MusicHost, CinemaHost e GamesHost: domínio (sem porta) onde o serviço atende na raiz.
	MusicHost, CinemaHost, GamesHost string
	// CORSOrigins são as origens (https://app.exemplo.com) que podem chamar as
	// três APIs do navegador. Vazio = só o que cada API já liberava; "*" libera todas.
	CORSOrigins []string
	// TrustedProxies são os proxies reversos (endereço ou rede) dos quais o
	// X-Forwarded-For vale pro endereço do cliente (freio de força bruta).
	// Vazio = DefaultTrustedProxies.
	TrustedProxies []string
}

// DefaultTrustedProxies: sem --trusted-proxy, só um proxy no próprio host.
var DefaultTrustedProxies = []string{"127.0.0.0/8", "::1"}

// stringList é uma flag repetível (--cors-origin a --cors-origin b ou "a,b").
type stringList struct{ p *[]string }

func (l stringList) String() string {
	if l.p == nil {
		return ""
	}
	return strings.Join(*l.p, ",")
}

func (l stringList) Set(v string) error {
	for _, o := range strings.Split(v, ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			*l.p = append(*l.p, o)
		}
	}
	return nil
}

func env(k, def string) string {
	if v, ok := os.LookupEnv("ARKFLIX_SERVER_" + k); ok {
		return v
	}
	return def
}

// envBool lê liga/desliga do ambiente (1/true/yes/on, 0/false/no/off);
// vazio ou outra coisa fica no padrão.
func envBool(k string, def bool) bool {
	switch strings.ToLower(strings.TrimSpace(env(k, ""))) {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	}
	return def
}

func lookPath(bin string) string {
	p, err := execLookPath(bin)
	if err != nil {
		return ""
	}
	return p
}

// Flags registra as opções no FlagSet e devolve a Config que elas preenchem.
func Flags(fs *flag.FlagSet) *Config {
	c := &Config{}
	fs.StringVar(&c.Addr, "addr", env("ADDR", ":8097"), "endereço de escuta")
	fs.StringVar(&c.Data, "data", env("DATA", "/var/lib/arkflix-server"), "pasta de dados do servidor")
	fs.StringVar(&c.Movies, "movies", env("MOVIES", ""), "pasta dos filmes")
	fs.StringVar(&c.Shows, "shows", env("SHOWS", ""), "pasta das séries")
	fs.StringVar(&c.Music, "music", env("MUSIC", ""), "pasta das músicas")
	fs.StringVar(&c.Games, "games", env("GAMES", ""), "pasta dos jogos (com roms/ e bios/)")
	fs.StringVar(&c.FFmpeg, "ffmpeg", env("FFMPEG", lookPath("ffmpeg")), "binário do ffmpeg")
	fs.StringVar(&c.FFprobe, "ffprobe", env("FFPROBE", lookPath("ffprobe")), "binário do ffprobe")
	fs.StringVar(&c.Name, "name", env("NAME", "arkflix"), "nome do servidor")
	fs.BoolVar(&c.Writable, "writable", envBool("WRITABLE", false), "deixa o painel de admin escrever nas pastas de mídia")
	fs.StringVar(&c.Hidden, "hidden", env("HIDDEN", ""), "pasta pra onde \"esconder\" move arquivos")
	fs.StringVar(&c.TMDBKey, "tmdb-key", env("TMDB_KEY", ""), "chave da API do TMDB (filmes e séries)")
	// o padrão vazio: o --help não mostra a chave que vem do ambiente
	fs.StringVar(&c.OMDBKey, "omdb-key", "", "chave da API do OMDb (notas da crítica; ou ARKFLIX_SERVER_OMDB_KEY)")
	fs.StringVar(&c.YouTubeID, "youtube-client-id", env("YOUTUBE_CLIENT_ID", ""), "id do app do Google (canais do YouTube)")
	fs.StringVar(&c.YouTubeSecret, "youtube-client-secret", "", "segredo do app do Google (ou ARKFLIX_SERVER_YOUTUBE_CLIENT_SECRET)")
	fs.StringVar(&c.YouTubeRedirect, "youtube-redirect", env("YOUTUBE_REDIRECT", ""), "endereço público de /api/v1/youtube/callback")
	fs.BoolVar(&c.Metadata, "metadata", envBool("METADATA", true), "busca capas e descrições na internet")
	fs.StringVar(&c.Language, "language", env("LANGUAGE", "pt-BR"), "idioma dos metadados")
	fs.StringVar(&c.MusicHost, "music-host", env("MUSIC_HOST", ""), "domínio onde a música (Subsonic/Navidrome) atende na raiz")
	fs.StringVar(&c.CinemaHost, "cinema-host", env("CINEMA_HOST", ""), "domínio onde os filmes (Jellyfin) atendem na raiz")
	fs.StringVar(&c.GamesHost, "games-host", env("GAMES_HOST", ""), "domínio onde os jogos (RomM) atendem na raiz")
	fs.StringVar(&c.WebDir, "web-dir", env("WEB_DIR", ""), "pasta do build do web (servido em /app/)")
	if v := env("CORS_ORIGINS", ""); v != "" {
		stringList{&c.CORSOrigins}.Set(v)
	}
	fs.Var(stringList{&c.CORSOrigins}, "cors-origin", "origem liberada pra chamar as APIs do navegador (repetível; * libera todas)")
	if v := env("TRUSTED_PROXIES", ""); v != "" {
		stringList{&c.TrustedProxies}.Set(v)
	}
	fs.Var(stringList{&c.TrustedProxies}, "trusted-proxy", "proxy reverso (endereço ou rede) cujo X-Forwarded-For vale (repetível; padrão: 127.0.0.1 e ::1)")
	return c
}

// Check valida e deixa os caminhos absolutos.
func (c *Config) Check() error {
	if c.Data == "" {
		return errors.New("falta --data")
	}
	if len(c.TrustedProxies) == 0 {
		c.TrustedProxies = DefaultTrustedProxies
	}
	for _, p := range c.TrustedProxies {
		if _, err := netip.ParsePrefix(p); err != nil {
			if _, err := netip.ParseAddr(p); err != nil {
				return errors.New("--trusted-proxy inválido (use endereço ou rede): " + p)
			}
		}
	}
	if c.OMDBKey == "" {
		c.OMDBKey = env("OMDB_KEY", "")
	}
	if c.YouTubeSecret == "" {
		c.YouTubeSecret = env("YOUTUBE_CLIENT_SECRET", "")
	}
	if c.Hidden == "" && c.Movies != "" {
		c.Hidden = filepath.Join(filepath.Dir(c.Movies), "escondidos")
	}
	for _, p := range []*string{&c.Data, &c.Movies, &c.Shows, &c.Music, &c.Games, &c.Hidden} {
		if *p == "" {
			continue
		}
		abs, err := filepath.Abs(*p)
		if err != nil {
			return err
		}
		*p = abs
	}
	if c.WebDir != "" {
		abs, err := filepath.Abs(c.WebDir)
		if err != nil {
			return err
		}
		if _, err := os.Stat(filepath.Join(abs, "index.html")); err != nil {
			return errors.New("--web-dir sem index.html: " + abs)
		}
		c.WebDir = abs
	}
	return os.MkdirAll(c.Data, 0o700)
}
