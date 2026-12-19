package main

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli"
	"github.com/stanleygomes/arkflix/desktop/internal/emuinstall"
)

// emulatorsCommand: `arkflix emulators`, que só o binário do app tem: instala
// os emuladores e os cores do RetroArch pelo mesmo instalador do botão
// "Instalar emuladores" (Flatpak no Linux, oficiais no Windows e macOS).
func emulatorsCommand(a *cli.App) *cobra.Command {
	var status bool
	cmd := &cobra.Command{
		Use:     "emulators [retroarch|ppsspp|pcsx2|cores]...",
		Short:   "instala os emuladores e os cores do RetroArch (ou --status)",
		GroupID: "setup",
		Long: "Sem nome, instala o que falta. Com nomes, reinstala/atualiza esses.\n" +
			"Linux: Flatpaks do Flathub no usuário (sem sudo).",
		Example: `arkflix emulators            # instala o que falta
arkflix emulators --status   # o que está instalado
arkflix emulators cores      # atualiza os cores do RetroArch`,
		RunE: func(_ *cobra.Command, args []string) error {
			if err := emuinstall.CheckNames(args); err != nil {
				return cli.UsageError{Msg: err.Error()}
			}
			in := emuinstall.New()
			if status {
				return a.Print(emulatorStatus(a, in.Status(context.Background())))
			}
			ctx, cancel := context.WithTimeout(context.Background(), time.Hour)
			defer cancel()
			s := a.Err()
			last := -1
			msg, err := in.Install(ctx, args, func(p float64) {
				if pct := int(p * 100); pct != last && s.On {
					last = pct
					fmt.Fprintf(a.Stderr, "\r   %s %3d%%  ", s.Bar(float64(pct), 32), pct)
				}
			})
			if s.On {
				fmt.Fprint(a.Stderr, "\r\033[K")
			}
			if err != nil {
				return err
			}
			out, _ := emulatorStatus(a, in.Status(context.Background()))
			return a.Print(joinLines(s.Green("✔")+" "+msg, out), nil)
		},
	}
	cmd.Flags().BoolVar(&status, "status", false, "só mostra o que está instalado")
	return cmd
}

func emulatorStatus(a *cli.App, st emuinstall.Status) (string, error) {
	s := a.Out()
	mark := func(ok bool) string {
		if ok {
			return s.Green("✔ instalado")
		}
		return s.Red("✘ falta")
	}
	var rows [][2]string
	for _, e := range st.Emulators {
		rows = append(rows, [2]string{e.Name, mark(e.Installed) + " " + s.Dim(e.Version)})
	}
	var missing []string
	for _, c := range st.Cores {
		if !c.Installed {
			missing = append(missing, c.ID)
		}
	}
	cores := s.Green(fmt.Sprintf("✔ %d/%d", len(st.Cores)-len(missing), len(st.Cores)))
	if len(missing) > 0 {
		cores = s.Red(fmt.Sprintf("✘ %d/%d", len(st.Cores)-len(missing), len(st.Cores))) + s.Dim(" faltam: "+strings.Join(missing, ", "))
	}
	rows = append(rows, [2]string{"cores", cores})
	if !st.CanInstall && st.Reason != "" {
		rows = append(rows, [2]string{"aviso", s.Yellow(st.Reason)})
	}
	return s.Box("emuladores", rows), nil
}

func joinLines(parts ...string) string {
	var out []string
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, "\n")
}
