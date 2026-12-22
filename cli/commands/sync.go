package commands

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/media"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// syncTarget: pasta no HD -> pasta no servidor. twoWay: nasce também no
// servidor (música baixada lá, jogo enviado pela web, save do PC).
type syncTarget struct {
	key, hd, remote string
	twoWay          bool
}

var syncTargets = []syncTarget{
	{"music", media.HDMusic, "musicas", true},
	{"movies", media.HDMovies, "Movies", false},
	{"shows", media.HDShows, "Shows", false},
	{"games", media.HDGames, "jogos", true},
	{"saves", media.HDSaves, "saves", true},
}

func syncKeys() []string {
	keys := make([]string, len(syncTargets))
	for i, t := range syncTargets {
		keys[i] = t.key
	}
	return keys
}

func cmdSync(a *app.App) *cobra.Command {
	var only []string
	var dry bool
	cmd := &cobra.Command{
		Use:     "sync",
		Short:   "HD ↔ servidor (música, jogos e saves nos dois sentidos)",
		GroupID: "server",
		Long: "rsync --update: nunca troca um arquivo mais novo do outro lado.\n" +
			"Música, jogos e saves: traz do servidor e depois envia. Filmes e séries: só envia.\n\n" + writesProd,
		Example: `arkflix sync --dry-run                 # mostra o que mudaria
arkflix sync --only music,games
arkflix sync`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error { return a.Print(syncAll(a, only, dry)) },
	}
	cmd.Flags().StringSliceVar(&only, "only", syncKeys(), "o que sincronizar")
	cmd.Flags().BoolVar(&dry, "dry-run", false, "só mostra o que mudaria")
	return cmd
}

func syncAll(a *app.App, only []string, dry bool) (string, error) {
	chosen := map[string]bool{}
	for _, key := range only {
		key = strings.TrimSpace(key)
		known := false
		for _, t := range syncTargets {
			known = known || t.key == key
		}
		if !known {
			return "", app.UsageError{Msg: fmt.Sprintf("--only inválido: %s (use %s)", key, strings.Join(syncKeys(), ","))}
		}
		chosen[key] = true
	}
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	root, err := a.NeedMediaRoot()
	if err != nil {
		return "", err
	}
	if err := a.RequireBins("rsync", "ssh"); err != nil {
		return "", err
	}
	s := ui.New(a.Stderr)
	var done, failed []string
	for _, t := range syncTargets {
		if !chosen[t.key] {
			continue
		}
		a.Logf("\n%s %s", s.Title("◆"), s.Bold(t.key))
		source := filepath.Join(root, t.hd)
		target := a.Remote(a.RemotePath(t.remote) + "/")
		var code int
		if t.twoWay {
			// --dry-run não grava nada: só avisa que a pasta nasceria
			missing := !app.IsDir(source)
			if missing && dry {
				a.Logf("📁 criaria %s", source)
			} else if err := os.MkdirAll(source, 0o755); err != nil {
				return "", err
			}
			var skip []string
			if t.key == "music" {
				skip = []string{"--exclude=" + media.ArchiveName}
			}
			code, err = a.Rsync(target, source+"/", dry, skip...)
			// pasta que ainda não existe não tem o que enviar
			if err == nil && code == 0 && !(missing && dry) {
				code, err = a.Rsync(source+"/", target, dry, skip...)
			}
			if err == nil && code == 0 && t.key == "music" {
				err = mergeArchive(a, filepath.Join(source, media.ArchiveName), dry)
			}
			if err == nil && code == 0 && t.key == "games" && !dry {
				if scanErr := a.RommScan(); scanErr != nil {
					a.Logf("⚠ scan do RomM não rodou: %v", scanErr)
				}
			}
		} else if !app.IsDir(source) {
			a.Logf("%s %s não existe, pulando", s.Yellow("⚠"), source)
			continue
		} else {
			code, err = a.Rsync(source+"/", target, dry)
		}
		if err != nil {
			return "", err
		}
		if code == 0 {
			done = append(done, t.key)
		} else {
			failed = append(failed, fmt.Sprintf("%s (exit %d)", t.key, code))
		}
	}
	if len(done) > 0 && !dry {
		a.ServerScan()
	}
	if len(failed) > 0 {
		return "", app.Failure(len(done) > 0, fmt.Sprintf("sync falhou: %s; ok: %s",
			strings.Join(failed, ", "), app.JoinOr(done, "-")))
	}
	return fmt.Sprintf("🔄 sincronizado%s: %s", app.DryTag(dry), app.JoinOr(done, "nada")), nil
}
