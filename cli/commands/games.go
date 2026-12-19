package commands

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/games"
	"github.com/stanleygomes/arkflix/cli/internal/media"
	"github.com/stanleygomes/arkflix/cli/internal/run"
)

func needsUnpack(a *app.App, path string) bool {
	if games.IsPacked(path) {
		return true
	}
	if !strings.EqualFold(filepath.Ext(path), ".zip") {
		return false
	}
	names, err := packedNames(a, path)
	if err != nil {
		return false
	}
	return games.HasDisc(names)
}

// packedNames: arquivos dentro de um zip/7z/rar, via `7z l` (sem extrair).
func packedNames(a *app.App, path string) ([]string, error) {
	if err := a.RequireBins("7z"); err != nil {
		return nil, err
	}
	out, err := a.Exec.Output(nil, "7z", "l", "-ba", "-slt", path)
	if err != nil {
		return nil, fmt.Errorf("7z não abriu %s: %s", filepath.Base(path), truncate(err.Error(), 200))
	}
	return games.Parse7zList(out), nil
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// romConsole: o console do jogo pelo arquivo (ou pelo que tem dentro) + motivo.
func romConsole(a *app.App, path string) (string, string) {
	if app.IsDir(path) {
		var names []string
		_ = filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
			if err == nil && d.Type().IsRegular() {
				names = append(names, p)
			}
			return nil
		})
		return games.ConsoleOf(names)
	}
	ext := strings.ToLower(filepath.Ext(path))
	if ext == ".chd" && games.ChdIsDVD(path) {
		return "", "CHD de DVD (PS2 ou PSP): ponha na subpasta ps2/ ou psp/"
	}
	if c := games.ByExt(path); c != "" {
		return c, ""
	}
	if games.IsPacked(path) || ext == ".zip" {
		names, err := packedNames(a, path)
		if err != nil {
			return "", err.Error()
		}
		return games.ConsoleOf(names)
	}
	if ext == "" {
		ext = "(nenhuma)"
	}
	return "", "extensão " + ext + " não diz o console"
}

// unpack extrai um pacote e devolve o jogo: um arquivo ou uma pasta (PS1:
// .cue + .bin juntos, com o nome do .cue).
func unpack(a *app.App, path, into string) (string, error) {
	if _, err := a.Exec.Output(nil, "7z", "x", "-y", "-bso0", "-bsp0", "-o"+into, path); err != nil {
		return "", fmt.Errorf("7z não extraiu %s: %s", filepath.Base(path), truncate(err.Error(), 200))
	}
	var ecms, cues []string
	_ = filepath.WalkDir(into, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() {
			switch strings.ToLower(filepath.Ext(p)) {
			case ".ecm":
				ecms = append(ecms, p)
			case ".cue":
				cues = append(cues, p)
			}
		}
		return nil
	})
	// .bin.ecm (CD comprimido que nenhum emulador lê): volta pra .bin
	for _, ecm := range ecms {
		if err := a.RequireBins("ecm2bin"); err != nil {
			return "", err
		}
		plain := strings.TrimSuffix(ecm, filepath.Ext(ecm))
		if _, err := a.Exec.Output(nil, "ecm2bin", ecm, plain); err != nil {
			return "", fmt.Errorf("ecm2bin falhou em %s", filepath.Base(ecm))
		}
		os.Remove(ecm)
		a.Logf("💿 %s → %s", filepath.Base(ecm), filepath.Base(plain))
	}
	for _, cue := range cues {
		if changed, _ := games.FixCue(cue); changed {
			a.Logf("🩹 %s: FILE corrigido pro arquivo ao lado", filepath.Base(cue))
		}
	}
	entries, err := os.ReadDir(into)
	if err != nil {
		return "", err
	}
	var visible []os.DirEntry
	for _, e := range entries {
		if !strings.HasPrefix(e.Name(), ".") {
			visible = append(visible, e)
		}
	}
	if len(visible) == 1 {
		// sem o número de catálogo na frente ("1571 - LEGO Batman (USA).iso")
		entry := filepath.Join(into, visible[0].Name())
		if clean := games.CleanCatalog(visible[0].Name()); clean != visible[0].Name() {
			renamed := filepath.Join(into, clean)
			if err := os.Rename(entry, renamed); err == nil {
				entry = renamed
			}
		}
		return entry, nil
	}
	name := media.Stem(path)
	if top, _ := filepath.Glob(filepath.Join(into, "*.cue")); len(top) > 0 {
		sort.Strings(top)
		name = media.Stem(top[0])
	}
	game := filepath.Join(into, name)
	if err := os.Mkdir(game, 0o755); err != nil {
		return "", err
	}
	for _, e := range visible {
		if err := os.Rename(filepath.Join(into, e.Name()), filepath.Join(game, e.Name())); err != nil {
			return "", err
		}
	}
	return game, nil
}

func cmdGames(a *app.App) *cobra.Command {
	var console string
	var dry bool
	cmd := &cobra.Command{
		Use:     "games [pasta]",
		Short:   "jogos de uma pasta → roms/<console>/ do servidor",
		GroupID: "send",
		Long: "O console vem de: --console > subpasta com o nome do console > extensão ou\n" +
			"o que tem dentro do zip/7z/rar. 7z/rar e zip com imagem de disco são\n" +
			"extraídos um por vez. A pasta é uma fila: o que subiu vai pra <pasta>/.enviados/.\n" +
			"Só dump seu ou homebrew.\n\n" + writesProd,
		Example: `arkflix games ~/jogos-novos --dry-run  # mostra o console de cada um
arkflix games ~/jogos-novos
arkflix games . --console psp`,
		Args: cobra.MaximumNArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			if console != "" && !games.IsConsole(console) {
				return app.UsageError{Msg: "--console inválido: " + console + " (" + strings.Join(games.Consoles(), ", ") + ")"}
			}
			dir := a.Config().GamesInbox
			if len(args) == 1 {
				dir = args[0]
			}
			if dir == "" {
				return app.UsageError{Msg: "diga a pasta (arkflix games <pasta>) ou configure: arkflix config set games_inbox <pasta>"}
			}
			abs, _ := filepath.Abs(config.ExpandHome(dir))
			return a.Print(sendGames(a, abs, console, dry))
		},
	}
	cmd.Flags().StringVar(&console, "console", "", "força o console (padrão: detecta)")
	cmd.Flags().BoolVar(&dry, "dry-run", false, "só mostra o que faria")
	return cmd
}

func sendGames(a *app.App, src, forced string, dry bool) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	if err := a.RequireBins("rsync", "ssh"); err != nil {
		return "", err
	}
	if !app.IsDir(src) {
		return "", fmt.Errorf("pasta não existe: %s", src)
	}
	plan := map[string][]string{}
	var order, skipped []string
	place := func(item, console string) {
		rel, _ := filepath.Rel(src, item)
		ext := strings.ToLower(filepath.Ext(item))
		if !app.IsDir(item) && (games.IsPacked(item) || ext == ".zip") {
			if _, err := packedNames(a, item); err != nil {
				skipped = append(skipped, "❓ "+rel+": pacote corrompido ou incompleto")
				return
			}
		}
		slug, why := console, ""
		if slug == "" {
			slug, why = romConsole(a, item)
		}
		if slug == "" {
			skipped = append(skipped, "❓ "+rel+": "+why)
			return
		}
		if _, seen := plan[slug]; !seen {
			order = append(order, slug)
		}
		plan[slug] = append(plan[slug], item)
	}
	entries, err := os.ReadDir(src)
	if err != nil {
		return "", err
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		item := filepath.Join(src, e.Name())
		if e.IsDir() && games.IsConsole(e.Name()) {
			inner, _ := os.ReadDir(item)
			for _, i := range inner {
				if !strings.HasPrefix(i.Name(), ".") {
					c := forced
					if c == "" {
						c = e.Name()
					}
					place(filepath.Join(item, i.Name()), c)
				}
			}
			continue
		}
		place(item, forced)
	}

	var lines []string
	for _, slug := range order {
		names := make([]string, len(plan[slug]))
		for i, it := range plan[slug] {
			names[i] = filepath.Base(it)
		}
		lines = append(lines, fmt.Sprintf("🎮 %s: %s", slug, strings.Join(names, ", ")))
	}
	var failed []string
	sent := 0
	shelve := func(item string) {
		sent++
		if dry {
			return
		}
		rel, _ := filepath.Rel(src, item)
		dest := filepath.Join(src, ".enviados", rel)
		_ = os.MkdirAll(filepath.Dir(dest), 0o755)
		_ = os.Rename(item, dest)
	}
	rsyncArgs := a.RsyncArgs(!a.IsLocal(), dry, "-avP")
	for _, slug := range order {
		items := plan[slug]
		dir := a.RemotePath("jogos", "roms", slug)
		target := a.Remote(dir + "/")
		if !dry {
			if _, err := a.SSH(a.Sudo()+"mkdir -p "+run.Quote(dir), ""); err != nil {
				return "", err
			}
		}
		// zip e ROM solta vão como estão; pasta (PS1 com .cue/.bin) vai inteira
		var plain, packed []string
		for _, it := range items {
			if needsUnpack(a, it) {
				packed = append(packed, it)
			} else {
				plain = append(plain, it)
			}
		}
		if len(plain) > 0 {
			code, err := a.Exec.Run(append(append(append([]string{}, rsyncArgs...), plain...), target)...)
			if err != nil || code != 0 {
				failed = append(failed, slug+" (rsync)")
			} else {
				for _, it := range plain {
					shelve(it)
				}
			}
		}
		// pacote: um por vez (PS1 extraído = 500-700 MB), extrai, envia, apaga a cópia
		for _, it := range packed {
			if dry {
				a.Logf("📦 %s seria extraído e enviado", filepath.Base(it))
				continue
			}
			ok := func() bool {
				tmp, err := os.MkdirTemp(src, ".unpack-")
				if err != nil {
					failed = append(failed, err.Error())
					return false
				}
				defer os.RemoveAll(tmp)
				game, err := unpack(a, it, tmp)
				if err != nil {
					failed = append(failed, err.Error())
					return false
				}
				a.Logf("📦 %s → %s/", filepath.Base(it), filepath.Base(game))
				code, err := a.Exec.Run(append(append([]string{}, rsyncArgs...), game, target)...)
				if err != nil || code != 0 {
					failed = append(failed, filepath.Base(it)+" (rsync)")
					return false
				}
				return true
			}()
			if ok {
				shelve(it)
			}
		}
	}

	lines = append(lines, skipped...)
	switch {
	case len(order) == 0:
		lines = append(lines, "nada pra enviar")
	case dry:
		lines = append(lines, "✅ enviaria (dry-run)")
	case len(failed) == 0:
		if err := a.RommScan(); err != nil {
			lines = append(lines, "✅ enviado. ⚠ o scan do RomM não disparou: RomM > Scan > Quick scan")
			a.ServerScan()
			return "", app.PartialError{Msg: strings.Join(lines, "\n")}
		}
		a.ServerScan()
		lines = append(lines, "✅ enviado: aparece no servidor depois do scan")
	}
	if len(failed) > 0 {
		lines = append(lines, "falhou: "+strings.Join(failed, ", "))
		return "", app.Failure(sent > 0, strings.Join(lines, "\n"))
	}
	return strings.Join(lines, "\n"), nil
}
