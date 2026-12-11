package romm

import (
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/media"
)

// consolePhotos: console (pasta/slug da plataforma) → arquivo no Wikimedia
// Commons (fotos do Evan-Amos, domínio público, e uma de gabinete de
// fliperama). É só um mapa de nomes: o servidor baixa a foto na 1ª vez que
// alguém pede e guarda no disco. Os créditos estão em docs/creditos-fotos.md.
var consolePhotos = map[string]string{
	"nes":       "NES-Console-Set.jpg",
	"famicom":   "NES-Console-Set.jpg",
	"snes":      "SNES-Mod1-Console-Set.jpg",
	"sfam":      "SNES-Mod1-Console-Set.jpg",
	"n64":       "N64-Console-Set.png",
	"gb":        "Game-Boy-FL.jpg",
	"gbc":       "Nintendo-Game-Boy-Color-FL.png",
	"gba":       "Nintendo-Game-Boy-Advance-Purple-FL.jpg",
	"nds":       "Nintendo-DS-Fat-Blue.jpg",
	"switch":    "Nintendo-Switch-Console-Docked-wJoyConRB.jpg",
	"psx":       "PSX-Console-wController.jpg",
	"ps":        "PSX-Console-wController.jpg",
	"ps2":       "PS2-Fat-Console-Set.jpg",
	"psp":       "Psp-1000.jpg",
	"genesis":   "Sega-Genesis-Mod1-Set.jpg",
	"megadrive": "Sega-Mega-Drive-JP-Mk1-Console-Set.jpg",
	"saturn":    "Sega-Saturn-Console-Set-Mk1.jpg",
	"atari2600": "Atari-2600-Wood-4Sw-Set.jpg",
	"tg16":      "TurboGrafx16-Console-Set.jpg",
	"pcengine":  "TurboGrafx16-Console-Set.jpg",
	"arcade":    "Asteroids upright cabinet.jpg",
}

// commonsFile é de onde saem as fotos (muda nos testes).
var commonsFile = "https://commons.wikimedia.org/wiki/Special:FilePath/"

var (
	photoMu    sync.Mutex
	photoMiss  = map[string]time.Time{} // falhas recentes: não insiste a cada pedido
	photoRetry = 10 * time.Minute
)

func hasConsolePhoto(slug string) bool {
	_, ok := consolePhotos[strings.ToLower(slug)]
	return ok
}

func consolePhotoPath(slug string) string { return "/assets/romm/platforms/" + strings.ToLower(slug) }

// consolePhoto é o GET /assets/romm/platforms/{slug} (público, como as capas).
func (a *api) consolePhoto(w http.ResponseWriter, r *http.Request, _ *caller) {
	slug := strings.ToLower(r.PathValue("slug"))
	name, ok := consolePhotos[slug]
	if !ok {
		fail(w, http.StatusNotFound, "Not Found")
		return
	}
	file, err := a.fetchConsolePhoto(r, slug, name)
	if err != nil {
		slog.Warn("foto do console", "console", slug, "err", err)
		fail(w, http.StatusNotFound, "Not Found")
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=86400")
	a.d.Media.Image(w, r, file, media.ImageOpts{MaxWidth: 640})
}

// fetchConsolePhoto devolve o arquivo no disco, baixando se faltar.
func (a *api) fetchConsolePhoto(r *http.Request, slug, name string) (string, error) {
	dir := filepath.Join(a.d.Config.Data, "consoles")
	for _, ext := range []string{".png", ".jpg"} {
		if _, err := os.Stat(filepath.Join(dir, slug+ext)); err == nil {
			return filepath.Join(dir, slug+ext), nil
		}
	}
	photoMu.Lock()
	if t, bad := photoMiss[slug]; bad && time.Since(t) < photoRetry {
		photoMu.Unlock()
		return "", errors.New("falhou há pouco")
	}
	photoMu.Unlock()
	file, err := downloadPhoto(r, dir, slug, name)
	photoMu.Lock()
	defer photoMu.Unlock()
	if err != nil {
		photoMiss[slug] = time.Now()
		return "", err
	}
	delete(photoMiss, slug)
	return file, nil
}

func downloadPhoto(r *http.Request, dir, slug, name string) (string, error) {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, commonsFile+url.PathEscape(name)+"?width=1280", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "arkflix-server/1.0 (fotos de consoles; servidor de midia caseiro)")
	res, err := (&http.Client{Timeout: time.Minute}).Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", errors.New("Commons respondeu " + res.Status)
	}
	ext := ".jpg"
	if mt, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type")); mt == "image/png" {
		ext = ".png"
	} else if mt != "image/jpeg" {
		return "", errors.New("tipo inesperado: " + mt)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	tmp, err := os.CreateTemp(dir, ".baixando-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	if _, err := io.Copy(tmp, res.Body); err != nil {
		tmp.Close()
		return "", err
	}
	if err := tmp.Close(); err != nil {
		return "", err
	}
	dst := filepath.Join(dir, slug+ext)
	return dst, os.Rename(tmp.Name(), dst)
}
