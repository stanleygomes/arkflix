package commands

import (
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/run"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

func cmdConfig(a *app.App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "config",
		Short:   "configura o servidor SSH e as pastas (assistente)",
		GroupID: "setup",
		Long: "Sem argumento, abre o assistente: pergunta o servidor, testa a conexão\n" +
			"e as pastas, e grava só nesta máquina. Enter mantém o valor entre [ ].",
		Example: `arkflix config                         # assistente passo a passo
arkflix config show                    # painel: o que está configurado e se responde
arkflix config set ssh meuservidor     # troca um valor só
arkflix config set media_root /media/hd
arkflix config path                    # onde fica o arquivo`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if !ui.IsTerminal(a.Stdin) {
				return errors.New("o assistente precisa de um terminal (ou use: arkflix config set <chave> <valor>)")
			}
			current, err := config.Load(a.CfgPath)
			if err != nil {
				current = config.Default()
			}
			if _, err := a.Wizard(current); err != nil {
				return err
			}
			return a.Print(configShow(a), nil)
		},
	}
	cmd.AddCommand(&cobra.Command{
		Use:   "show",
		Short: "mostra a configuração e testa o servidor e o HD",
		Args:  cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if _, err := os.Stat(a.CfgPath); err != nil {
				return fmt.Errorf("ainda não configurado: rode `arkflix config`")
			}
			return a.Print(configShow(a), nil)
		},
	})
	keys := make([]string, 0, len(config.Keys))
	for k := range config.Keys {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var keyHelp strings.Builder
	for _, k := range keys {
		fmt.Fprintf(&keyHelp, "  %-17s %s\n", k, config.Keys[k])
	}
	cmd.AddCommand(&cobra.Command{
		Use:       "set <chave> <valor>",
		Short:     "troca um valor (sem abrir o assistente)",
		Long:      "Chaves:\n" + keyHelp.String(),
		Args:      cobra.ExactArgs(2),
		ValidArgs: keys,
		RunE: func(_ *cobra.Command, args []string) error {
			return a.Print(configSet(a, args[0], args[1]))
		},
	})
	cmd.AddCommand(&cobra.Command{
		Use:   "path",
		Short: "mostra onde fica o arquivo de configuração",
		Args:  cobra.NoArgs,
		RunE:  func(*cobra.Command, []string) error { return a.Print(a.CfgPath, nil) },
	})
	return cmd
}

func configSet(a *app.App, key, value string) (string, error) {
	c, err := config.Load(a.CfgPath)
	if errors.Is(err, os.ErrNotExist) {
		c, err = config.Default(), nil
	}
	if err != nil {
		return "", err
	}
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
			return "", app.UsageError{Msg: "remote_sudo aceita sim ou não"}
		}
	case "media_root":
		c.MediaRoot = config.ExpandHome(value)
	case "games_inbox":
		c.GamesInbox = config.ExpandHome(value)
	case "mount_dir":
		c.MountDir = config.ExpandHome(value)
	case "health":
		c.Health = config.SplitList(value)
	case "server_container":
		c.ServerContainer = value
	case "romm_container":
		c.RommContainer = value
	default:
		return "", app.UsageError{Msg: fmt.Sprintf("chave desconhecida: %s (arkflix config set --help)", key)}
	}
	if err := config.Save(a.CfgPath, c); err != nil {
		return "", err
	}
	s := ui.New(a.Stdout)
	return fmt.Sprintf("%s %s = %s", s.Green("✔"), s.Bold(key), value), nil
}

// configShow: painel com cada valor e, ao lado, se ele funciona agora.
func configShow(a *app.App) string {
	c := a.Config()
	s := ui.New(a.Stdout)
	se := ui.New(a.Stderr)
	ok := func(good bool, yes, no string) string {
		if good {
			return s.Green("✔ " + yes)
		}
		return s.Yellow("⚠ " + no)
	}
	sp := se.Spin(a.Stderr, "testando o servidor "+c.SSH)
	_, sshErr := a.Exec.Output(nil, app.ShellArgs(c.SSH, "test -d "+run.Quote(c.RemoteMedia))...)
	sp.End(sshErr == nil, map[bool]string{true: "servidor respondeu", false: "servidor não respondeu"}[sshErr == nil])

	hd := s.Dim("—")
	if c.MediaRoot != "" {
		hd = c.MediaRoot + "  " + ok(app.IsDir(c.MediaRoot), "montado", "não encontrado")
	}
	sudo := "não"
	if c.RemoteSudo {
		sudo = "sim"
	}
	health := s.Dim("—")
	if len(c.Health) > 0 {
		health = fmt.Sprintf("%d endereços %s", len(c.Health), s.Dim("(arkflix health testa)"))
	}
	rows := [][2]string{
		{"servidor", c.SSH + "  " + ok(sshErr == nil, "conecta", "não conecta")},
		{"mídia", c.RemoteMedia + "  " + ok(sshErr == nil, "existe", "não conferida")},
		{"sudo", sudo},
		{"HD", hd},
		{"jogos (games)", orDash(s, c.GamesInbox)},
		{"mount", orDash(s, mountDir(a))},
		{"health", health},
		{"scan", orDash(s, app.JoinNonEmpty(" + ", strings.TrimPrefix(c.ServerContainer, "none"), c.RommContainer))},
		{"arquivo", s.Dim(a.CfgPath)},
	}
	return s.Box("arkflix config", rows)
}

func orDash(s ui.Style, v string) string {
	if v == "" {
		return s.Dim("—")
	}
	return v
}
