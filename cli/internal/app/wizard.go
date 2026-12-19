package app

import (
	"errors"
	"fmt"
	"strings"

	"charm.land/huh/v2"

	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/run"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// Wizard: o assistente do `arkflix config` (huh). Pergunta o servidor e
// testa o SSH na hora, depois as pastas em páginas, confere o que dá e grava.
func (a *App) Wizard(c *config.Config) (*config.Config, error) {
	s := a.Err()
	w := a.Stderr
	form := func(groups ...*huh.Group) error {
		err := huh.NewForm(groups...).WithTheme(s.Theme()).
			WithInput(a.Stdin).WithOutput(a.Stderr).WithShowHelp(true).
			WithWidth(ui.FormWidth(a.Stderr)).Run()
		if errors.Is(err, huh.ErrUserAborted) {
			return errors.New("configuração cancelada (nada foi gravado)")
		}
		return err
	}

	fmt.Fprintln(w)
	fmt.Fprint(w, s.Banner())
	fmt.Fprintln(w)
	fmt.Fprintln(w, s.Title("⚙️  Configurar o arkflix")+s.Dim("  ·  fica só nesta máquina, fora do git"))
	fmt.Fprintln(w)

	// 1. servidor: pergunta e testa até conectar (ou a pessoa desistir)
	for {
		err := form(huh.NewGroup(
			huh.NewInput().Title("Servidor SSH").
				Description("Um Host do ~/.ssh/config (ex.: meuservidor) ou user@host, com login por chave.\n" +
					"Rodando no próprio servidor? Digite local.").
				Placeholder("meuservidor").Value(&c.SSH).
				Validate(func(v string) error {
					if strings.TrimSpace(v) == "" {
						return errors.New("precisa de um servidor")
					}
					if strings.ContainsAny(v, " '\"") {
						return errors.New("sem espaço nem aspas")
					}
					return nil
				}),
		).Title(s.Step(1, 3, "Servidor")))
		if err != nil {
			return nil, err
		}
		c.SSH = strings.TrimSpace(c.SSH)
		sp := s.Spin(w, "conectando em "+c.SSH)
		out, err := a.Exec.Output(nil, ShellArgs(c.SSH, "true")...)
		if err == nil {
			sp.End(true, "conectou em "+s.Bold(c.SSH))
			break
		}
		sp.End(false, "não conectou: "+run.FirstLine(out, err))
		again := true
		if err := form(huh.NewGroup(huh.NewConfirm().Title("Tentar outro servidor?").
			Affirmative("Sim").Negative("Guardar assim mesmo").Value(&again))); err != nil {
			return nil, err
		}
		if !again {
			break
		}
	}

	// 2. as pastas, em páginas (Enter avança, Shift+Tab volta)
	health := strings.Join(c.Health, ", ")
	dir := func(v string) error {
		if v != "" && !strings.HasPrefix(v, "/") && !strings.HasPrefix(v, "~") {
			return errors.New("caminho absoluto (/...) ou começando com ~")
		}
		return nil
	}
	err := form(
		huh.NewGroup(
			huh.NewInput().Title("Pasta da mídia no servidor").
				Description("Com musicas/, Movies/, Shows/, jogos/ e saves/ dentro.").
				Placeholder(config.DefaultRemoteMedia).Value(&c.RemoteMedia).Validate(dir),
			huh.NewConfirm().Title("Escrever lá com sudo?").
				Description("Sim se a pasta é de outro usuário (o comum num servidor).").
				Affirmative("Sim").Negative("Não").Value(&c.RemoteSudo),
		).Title(s.Step(2, 3, "Mídia no servidor")),
		huh.NewGroup(
			huh.NewInput().Title("Pasta do HD externo").
				Description("Opcional. Sem HD: library, convert e sync ficam de fora.").
				Placeholder("/media/eu/hd").Value(&c.MediaRoot).Validate(dir),
			huh.NewInput().Title("Pasta dos jogos a enviar").
				Description("Opcional. A fila padrão do `arkflix games`.").
				Placeholder("~/jogos-novos").Value(&c.GamesInbox).Validate(dir),
			huh.NewInput().Title("Endereços do health").
				Description("Opcional. Separados por vírgula (ex.: https://midia.exemplo.com/health).").
				Value(&health),
		).Title(s.Step(3, 3, "Nesta máquina")),
	)
	if err != nil {
		return nil, err
	}
	if c.RemoteMedia = strings.TrimRight(strings.TrimSpace(c.RemoteMedia), "/"); c.RemoteMedia == "" {
		c.RemoteMedia = config.DefaultRemoteMedia
	}
	c.MediaRoot = config.ExpandHome(strings.TrimSpace(c.MediaRoot))
	c.GamesInbox = config.ExpandHome(strings.TrimSpace(c.GamesInbox))
	c.Health = config.SplitList(health)

	sp := s.Spin(w, "procurando "+c.RemoteMedia+" no servidor")
	if _, err := a.Exec.Output(nil, ShellArgs(c.SSH, "test -d "+run.Quote(c.RemoteMedia))...); err != nil {
		sp.End(false, c.RemoteMedia+" não existe lá (o `arkflix server up` cria): guardei assim mesmo")
	} else {
		sp.End(true, "achei "+c.RemoteMedia)
	}
	if c.MediaRoot != "" && !IsDir(c.MediaRoot) {
		fmt.Fprintln(w, s.Yellow("⚠")+" HD não encontrado agora (desligado?): guardei assim mesmo")
	}

	if err := config.Save(a.CfgPath, c); err != nil {
		return nil, err
	}
	fmt.Fprintf(w, "%s salvo em %s\n\n", s.Green("✔"), s.Bold(a.CfgPath))
	a.cfg = c
	return c, nil
}
