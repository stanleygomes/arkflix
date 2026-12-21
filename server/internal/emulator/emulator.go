// Package emulator serve o emulador do Arkflix (EmulatorJS) na mesma origem
// da API: a página /emulator/play e os arquivos do EmulatorJS em
// /emulator/data/, baixados do CDN dele sob demanda e guardados no disco.
// Os jogos vêm da própria API de jogos do servidor (nada passa pelo RomM).
package emulator

import (
	_ "embed"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/deps"
)

//go:embed play.html
var playPage []byte

// Cdn é de onde saem os arquivos do EmulatorJS (muda nos testes).
var Cdn = "https://cdn.emulatorjs.org/stable/data/"

// Handler atende /play e /data/*.
type Handler struct {
	dir    string
	client *http.Client
}

// New guarda o cache em <dados>/emulatorjs.
func New(d *deps.Deps) *Handler {
	return &Handler{dir: filepath.Join(d.Config.Data, "emulatorjs"), client: &http.Client{Timeout: 5 * time.Minute}}
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "método não permitido", http.StatusMethodNotAllowed)
		return
	}
	// threads do emulador (PSP, N64...) pedem a página isolada
	w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
	w.Header().Set("Cross-Origin-Embedder-Policy", "require-corp")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	switch {
	case r.URL.Path == "/play" || r.URL.Path == "/play/":
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Write(playPage)
	case strings.HasPrefix(r.URL.Path, "/data/"):
		h.data(w, r, strings.TrimPrefix(r.URL.Path, "/data/"))
	default:
		http.NotFound(w, r)
	}
}

// data entrega um arquivo do EmulatorJS, baixando na 1ª vez.
func (h *Handler) data(w http.ResponseWriter, r *http.Request, name string) {
	clean := path.Clean("/" + name)[1:]
	// só nome de arquivo do CDN: com "?" no caminho (%3F), cada valor virava
	// um pedido diferente ao CDN e mais uma cópia no disco, sem login
	if clean == "" || clean != name || !dataName.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	file := filepath.Join(h.dir, filepath.FromSlash(clean))
	fi, err := os.Stat(file)
	if err == nil && fi.IsDir() { // sem listagem de pasta
		http.NotFound(w, r)
		return
	}
	if err != nil {
		if err := h.fetch(r, clean, file); err != nil {
			slog.Warn("emulador: não baixou", "arquivo", clean, "err", err)
			http.Error(w, "arquivo do emulador indisponível", http.StatusBadGateway)
			return
		}
	}
	w.Header().Set("Cache-Control", "public, max-age=86400")
	http.ServeFile(w, r, file)
}

var (
	errUpstream = errors.New("resposta inesperada do CDN")
	errTooBig   = errors.New("arquivo do CDN grande demais")
	dataName    = regexp.MustCompile(`^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$`)
)

// maxDataFile: o maior core do EmulatorJS fica bem abaixo disso.
const maxDataFile = 256 << 20

func (h *Handler) fetch(r *http.Request, name, file string) error {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, Cdn+name, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "arkflix-server (emulador)")
	res, err := h.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return errUpstream
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(file), ".baixando-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	n, err := io.Copy(tmp, io.LimitReader(res.Body, maxDataFile+1))
	if err == nil && n > maxDataFile {
		err = errTooBig
	}
	if err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), file)
}
