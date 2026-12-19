package commands

import (
	"fmt"
	"io"
	"strings"

	"github.com/spf13/cobra"
	"github.com/spf13/pflag"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// helpFunc: help próprio, em grupos e com cor. O da raiz mostra também se a
// configuração já existe (e o que fazer se não existir).
func helpFunc(a *app.App, cmd *cobra.Command, _ []string) {
	w := cmd.OutOrStdout()
	s := ui.New(w)
	if cmd.HasParent() {
		commandHelp(a, w, s, cmd)
		return
	}
	if art := s.Banner(); art != "" {
		fmt.Fprintln(w, art)
	} else {
		fmt.Fprintf(w, "arkflix: %s\n", cmd.Short)
	}
	fmt.Fprintln(w)
	if a.Desktop {
		fmt.Fprintf(w, "  %s %s\n", s.Bold(ui.Pad("arkflix", 26)), "abre o app de jogos")
	}
	fmt.Fprintf(w, "  %s %s\n", s.Bold(ui.Pad("arkflix <comando>", 26)), "roda um comando abaixo")
	fmt.Fprintf(w, "  %s %s\n", s.Bold(ui.Pad("arkflix <comando> --help", 26)), "exemplos e opções do comando")
	for _, g := range groups {
		fmt.Fprintln(w)
		fmt.Fprintln(w, s.Title(g.Title))
		for _, c := range cmd.Commands() {
			if c.GroupID == g.ID && c.IsAvailableCommand() {
				fmt.Fprintf(w, "  %s %s\n", s.Cyan(ui.Pad(c.Name(), 10)), c.Short)
			}
		}
	}
	fmt.Fprintln(w)
	configHint(a, w, s)
}

// configHint: rodapé do help com o estado da configuração.
func configHint(a *app.App, w io.Writer, s ui.Style) {
	c, err := config.Load(a.CfgPath)
	switch {
	case err != nil:
		fmt.Fprintf(w, "%s ainda não configurado: rode %s (pergunta o servidor SSH e as pastas)\n",
			s.Yellow("⚙️"), s.Bold("arkflix config"))
	default:
		hd := s.Dim("sem HD")
		if c.MediaRoot != "" {
			hd = "HD " + c.MediaRoot
		}
		fmt.Fprintf(w, "%s servidor %s · mídia %s · %s %s\n", s.Green("⚙️"),
			s.Bold(c.SSH), c.RemoteMedia, hd, s.Dim("(arkflix config show)"))
	}
	if cr, err := a.LoadCredentials(); err == nil && cr.Token != "" {
		fmt.Fprintf(w, "%s API como %s %s\n", s.Green("🔑"), s.Bold(cr.User), s.Dim("(arkflix whoami · arkflix guide pra agentes)"))
	} else {
		fmt.Fprintf(w, "%s sem login na API: %s %s\n", s.Yellow("🔑"), s.Bold("arkflix login"), s.Dim("(arkflix guide pra agentes)"))
	}
}

func commandHelp(a *app.App, w io.Writer, s ui.Style, cmd *cobra.Command) {
	fmt.Fprintf(w, "%s %s\n", s.Title("arkflix "+cmd.Name()), s.Dim(cmd.Short))
	if cmd.Long != "" {
		fmt.Fprintln(w)
		fmt.Fprintln(w, strings.TrimSpace(cmd.Long))
	}
	fmt.Fprintln(w)
	fmt.Fprintf(w, "%s  %s\n", s.Bold("Uso:"), cmd.UseLine())
	if subs := cmd.Commands(); len(subs) > 0 {
		fmt.Fprintln(w)
		fmt.Fprintln(w, s.Bold("Comandos:"))
		for _, c := range subs {
			if c.IsAvailableCommand() {
				fmt.Fprintf(w, "  %s %s\n", s.Cyan(ui.Pad(c.Name(), 8)), c.Short)
			}
		}
	}
	if cmd.Example != "" {
		fmt.Fprintln(w)
		fmt.Fprintln(w, s.Bold("Exemplos:"))
		for _, line := range strings.Split(strings.TrimSpace(cmd.Example), "\n") {
			line = strings.TrimSpace(line)
			if cmdText, comment, ok := strings.Cut(line, "#"); ok {
				fmt.Fprintf(w, "  %s %s\n", ui.Pad(strings.TrimSpace(cmdText), 44), s.Dim("# "+strings.TrimSpace(comment)))
			} else {
				fmt.Fprintf(w, "  %s\n", line)
			}
		}
	}
	var flags []*pflag.Flag
	cmd.LocalFlags().VisitAll(func(f *pflag.Flag) {
		if !f.Hidden && f.Name != "help" {
			flags = append(flags, f)
		}
	})
	if len(flags) > 0 {
		fmt.Fprintln(w)
		fmt.Fprintln(w, s.Bold("Opções:"))
		for _, f := range flags {
			name := "--" + f.Name
			if f.Value.Type() != "bool" {
				name += " " + strings.ToUpper(f.Name)
			}
			usage := f.Usage
			if f.DefValue != "" && f.DefValue != "false" && f.DefValue != "[]" {
				usage += s.Dim(" (padrão: " + f.DefValue + ")")
			}
			fmt.Fprintf(w, "  %s %s\n", s.Cyan(ui.Pad(name, 22)), usage)
		}
	}
}

// writesProd: aviso padrão dos comandos que mexem no servidor.
const writesProd = "Escreve no servidor: rode antes com --dry-run se não tiver certeza.\nNunca apaga nada, nos dois lados."
