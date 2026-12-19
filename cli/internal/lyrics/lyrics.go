// Package lyrics busca letra de música no LRCLIB (lrclib.net, aberto e sem
// chave) e lê as tags de áudio que o ffprobe devolve.
package lyrics

import (
	"encoding/json"
	"math"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// BaseURL do LRCLIB.
const BaseURL = "https://lrclib.net/api"

// AudioExts: os arquivos que contam como música.
var AudioExts = map[string]bool{".mp3": true, ".m4a": true, ".opus": true, ".flac": true, ".ogg": true}

// IsAudio: a extensão é de música.
func IsAudio(name string) bool { return AudioExts[strings.ToLower(filepath.Ext(name))] }

// LrcPath: musica.mp3 -> musica.lrc.
func LrcPath(file string) string { return strings.TrimSuffix(file, filepath.Ext(file)) + ".lrc" }

// Track: o que a busca usa.
type Track struct {
	Artist, Title, Album string
	Duration             int // segundos
}

// ProbeArgs: o ffprobe que gera o JSON que ParseTags lê.
func ProbeArgs(file string) []string {
	return []string{"ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", file}
}

// ParseTags tira artista/título/álbum/duração do JSON do ffprobe; sem tag,
// usa o nome do arquivo ("Artista - Música").
func ParseTags(data []byte, fallback string) Track {
	var raw struct {
		Format struct {
			Duration string            `json:"duration"`
			Tags     map[string]string `json:"tags"`
		} `json:"format"`
	}
	_ = json.Unmarshal(data, &raw)
	tags := map[string]string{}
	for k, v := range raw.Format.Tags {
		if v = strings.TrimSpace(v); v != "" {
			tags[strings.ToLower(k)] = v
		}
	}
	t := Track{Artist: tags["artist"], Title: tags["title"], Album: tags["album"]}
	if t.Artist == "" {
		t.Artist = tags["album_artist"]
	}
	if (t.Artist == "" || t.Title == "") && strings.Contains(fallback, " - ") {
		artist, title, _ := strings.Cut(fallback, " - ")
		if t.Artist == "" {
			t.Artist = strings.TrimSpace(artist)
		}
		if t.Title == "" {
			t.Title = strings.TrimSpace(title)
		}
	}
	if t.Title == "" {
		t.Title = strings.TrimSpace(fallback)
	}
	d, _ := strconv.ParseFloat(raw.Format.Duration, 64)
	t.Duration = int(math.Round(d))
	return t
}

// Item: uma resposta do LRCLIB.
type Item struct {
	Synced   string  `json:"syncedLyrics"`
	Plain    string  `json:"plainLyrics"`
	Duration float64 `json:"duration"`
}

// Best: a sincronizada primeiro, depois a de duração mais próxima.
func Best(items []Item, duration int) string {
	best, bestScore := "", [2]int{2, math.MaxInt}
	for _, it := range items {
		if it.Synced == "" && it.Plain == "" {
			continue
		}
		score := [2]int{1, 0}
		if it.Synced != "" {
			score[0] = 0
		}
		if d := int(math.Round(it.Duration)); duration > 0 && d > 0 {
			score[1] = d - duration
			if score[1] < 0 {
				score[1] = -score[1]
			}
		}
		if score[0] < bestScore[0] || (score[0] == bestScore[0] && score[1] < bestScore[1]) {
			bestScore, best = score, it.Synced
			if best == "" {
				best = it.Plain
			}
		}
	}
	return best
}

// Client fala com o LRCLIB.
type Client struct {
	HTTP  *http.Client
	Base  string
	Agent string
}

// New: cliente com timeout de 15 s e User-Agent "arkflix-cli/<versão>".
func New(version string) *Client {
	return &Client{HTTP: &http.Client{Timeout: 15 * time.Second}, Base: BaseURL, Agent: "arkflix-cli/" + version}
}

func (c *Client) get(path string, q url.Values, into any) bool {
	req, err := http.NewRequest(http.MethodGet, c.Base+path+"?"+q.Encode(), nil)
	if err != nil {
		return false
	}
	req.Header.Set("User-Agent", c.Agent)
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK && json.NewDecoder(resp.Body).Decode(into) == nil
}

// Find: /get com artista e título exatos; se não achar, /search. "" = sem letra.
func (c *Client) Find(t Track) string {
	if t.Title == "" {
		return ""
	}
	if t.Artist != "" {
		q := url.Values{"artist_name": {t.Artist}, "track_name": {t.Title}}
		if t.Album != "" {
			q.Set("album_name", t.Album)
		}
		if t.Duration > 0 {
			q.Set("duration", strconv.Itoa(t.Duration))
		}
		var it Item
		if c.get("/get", q, &it) {
			if it.Synced != "" {
				return it.Synced
			}
			if it.Plain != "" {
				return it.Plain
			}
		}
	}
	var items []Item
	if c.get("/search", url.Values{"q": {strings.TrimSpace(t.Artist + " " + t.Title)}}, &items) {
		return Best(items, t.Duration)
	}
	return ""
}
