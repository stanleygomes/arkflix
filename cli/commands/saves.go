package commands

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/run"
)

// appConfigDir: a pasta do app desktop (~/.config/arkflix; a antiga,
// ~/.config/arkflix-games, enquanto o app instalado ainda for o de antes).
func appConfigDir() string {
	base, err := os.UserConfigDir()
	if err != nil {
		home, _ := os.UserHomeDir()
		base = filepath.Join(home, ".config")
	}
	cur, old := filepath.Join(base, "arkflix"), filepath.Join(base, "arkflix-games")
	if app.IsDir(cur) || !app.IsDir(old) {
		return cur
	}
	return old
}

// saveDirs: pasta no servidor (saves/<chave>) -> onde o emulador do PC grava.
// "arkflix-games/config" mantém o nome antigo pra não duplicar o backup.
func saveDirs() map[string]string {
	home, _ := os.UserHomeDir()
	app := filepath.Join(home, ".var", "app")
	return map[string]string{
		"retroarch/saves":      filepath.Join(app, "org.libretro.RetroArch/config/retroarch/saves"),
		"retroarch/states":     filepath.Join(app, "org.libretro.RetroArch/config/retroarch/states"),
		"ppsspp/SAVEDATA":      filepath.Join(app, "org.ppsspp.PPSSPP/config/ppsspp/PSP/SAVEDATA"),
		"ppsspp/PPSSPP_STATE":  filepath.Join(app, "org.ppsspp.PPSSPP/config/ppsspp/PSP/PPSSPP_STATE"),
		"pcsx2/memcards":       filepath.Join(app, "net.pcsx2.PCSX2/config/PCSX2/memcards"),
		"pcsx2/sstates":        filepath.Join(app, "net.pcsx2.PCSX2/config/PCSX2/sstates"),
		"es-de/gamelists":      filepath.Join(home, "ES-DE", "gamelists"),
		"arkflix-games/config": appConfigDir(),
	}
}

func cmdSaves(a *app.App) *cobra.Command {
	var restore, hook, dry bool
	cmd := &cobra.Command{
		Use:     "saves",
		Short:   "saves dos emuladores do PC ↔ servidor",
		GroupID: "server",
		Long: "RetroArch, PPSSPP e PCSX2 (Flatpak), gamelists do ES-DE e o app arkflix.\n" +
			"--update nos dois sentidos: nunca troca um save novo por um velho.\n" +
			"--install-hook faz o backup sozinho toda vez que um jogo fecha.\n\n" + writesProd,
		Example: `arkflix saves                          # PC → servidor
arkflix saves --restore                # servidor → PC (máquina nova)
arkflix saves --install-hook`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if hook {
				return a.Print(installHook(a))
			}
			return a.Print(saves(a, restore, dry))
		},
	}
	cmd.Flags().BoolVar(&restore, "restore", false, "servidor → PC")
	cmd.Flags().BoolVar(&hook, "install-hook", false, "backup automático ao fechar um jogo")
	cmd.Flags().BoolVar(&dry, "dry-run", false, "só mostra o que faria")
	return cmd
}

func saves(a *app.App, restore, dry bool) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	if err := a.RequireBins("rsync", "ssh"); err != nil {
		return "", err
	}
	base := a.RemotePath("saves")
	if !restore && !dry {
		if _, err := a.SSH(a.Sudo()+"mkdir -p "+run.Quote(base), ""); err != nil {
			return "", err
		}
	}
	there := map[string]bool{}
	if restore {
		out, err := a.SSH("cd "+run.Quote(base)+" 2>/dev/null && find . -mindepth 2 -maxdepth 2 -type d", "")
		if err != nil {
			return "", err
		}
		for _, l := range splitLines(out) {
			there[strings.TrimPrefix(l, "./")] = true
		}
	}
	dirs := saveDirs()
	names := make([]string, 0, len(dirs))
	for n := range dirs {
		names = append(names, n)
	}
	sort.Strings(names)
	var done, failed []string
	for _, name := range names {
		local := dirs[name]
		remote := a.Remote(base + "/" + name + "/")
		var code int
		var err error
		switch {
		case restore && !there[name]:
			continue // emulador nunca usado não tem pasta lá
		case restore:
			code, err = a.Rsync(remote, local+"/", dry, "--mkpath")
		case !app.IsDir(local):
			continue // emulador ainda não usado aqui
		default:
			code, err = a.Rsync(local+"/", remote, dry, "--mkpath")
		}
		if err != nil {
			return "", err
		}
		if code == 0 {
			done = append(done, name)
		} else {
			failed = append(failed, name)
		}
	}
	if len(failed) > 0 {
		return "", app.Failure(len(done) > 0, fmt.Sprintf("saves falhou: %s; ok: %s", strings.Join(failed, ", "), app.JoinOr(done, "-")))
	}
	verb := "💾 salvo no servidor"
	if restore {
		verb = "💾 restaurado"
	}
	return fmt.Sprintf("%s%s: %s", verb, app.DryTag(dry), app.JoinOr(done, "nada")), nil
}

// installHook: o ES-DE e o app arkflix rodam scripts/game-end/* quando um
// jogo fecha. O script chama este binário em segundo plano e só loga.
func installHook(a *app.App) (string, error) {
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	state, err := os.UserCacheDir()
	if err != nil {
		state = os.TempDir()
	}
	logFile := filepath.Join(state, "arkflix", "saves.log")
	home, _ := os.UserHomeDir()
	esde := filepath.Join(home, "ES-DE", "scripts", "game-end", "arkflix-saves.sh")
	appHook := filepath.Join(appConfigDir(), "scripts", "game-end", "arkflix-saves.sh")
	script := "#!/usr/bin/env bash\n# Instalado por: arkflix saves --install-hook\n" +
		fmt.Sprintf("mkdir -p %s\n( %s saves >> %s 2>&1 ) &\n",
			run.Quote(filepath.Dir(logFile)), run.Quote(self), run.Quote(logFile))
	for _, hook := range []string{esde, appHook} {
		if err := os.MkdirAll(filepath.Dir(hook), 0o755); err != nil {
			return "", err
		}
		if err := os.WriteFile(hook, []byte(script), 0o755); err != nil {
			return "", err
		}
	}
	settings := filepath.Join(home, "ES-DE", "settings", "es_settings.xml")
	if data, err := os.ReadFile(settings); err == nil {
		on := `<bool name="CustomEventScripts" value="true" />`
		off := `<bool name="CustomEventScripts" value="false" />`
		text := string(data)
		switch {
		case strings.Contains(text, off):
			_ = os.WriteFile(settings, []byte(strings.ReplaceAll(text, off, on)), 0o644)
		case !strings.Contains(text, on):
			_ = os.WriteFile(settings, []byte(strings.TrimRight(text, "\n")+"\n"+on+"\n"), 0o644)
		}
	}
	return fmt.Sprintf("🪝 hooks: %s (app) e %s (ES-DE); log em %s", appHook, esde, logFile), nil
}
