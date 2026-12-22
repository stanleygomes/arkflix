package commands

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"

	"charm.land/huh/v2"
	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

type meJSON struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Admin bool   `json:"admin"`
}

type tokenJSON struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Device   string  `json:"device"`
	Created  *string `json:"createdAt"`
	LastUsed *string `json:"lastUsed"`
	Current  bool    `json:"current"`
	Token    string  `json:"token,omitempty"`
	User     *meJSON `json:"user,omitempty"`
}

func defaultTokenName() string {
	host, _ := os.Hostname()
	if host == "" {
		return "arkflix cli"
	}
	return "arkflix cli @ " + host
}

func cmdLogin(a *app.App) *cobra.Command {
	var url, user, name string
	var password, passwordStdin bool
	cmd := &cobra.Command{
		Use:     "login",
		Short:   "entra no servidor e guarda um token de API (o que os outros comandos usam)",
		GroupID: "api",
		Long: "Sem senha (padrão): cria o token dentro do servidor da config, por SSH ou na\n" +
			"própria máquina (`ssh: local`): quem entra no servidor já pode tudo.\n" +
			"Com --password: usuário e senha pela API (servidor de outra pessoa, sem SSH).\n\n" +
			"O endereço sai do `server up`: domínio = HTTPS; sem domínio, 127.0.0.1 (local)\n" +
			"ou um túnel SSH aberto a cada comando. --url força um endereço.\n" +
			"Guarda em credentials.json (600) ao lado do cli.json. Pra um agente sem\n" +
			"arquivo: ARKFLIX_URL e ARKFLIX_TOKEN.",
		Example: `arkflix login                                    # admin, pelo SSH da config
arkflix login --user ana --name "meu agente"
arkflix login --url https://midia.exemplo.com --password
echo "$SENHA" | arkflix login --url https://midia.exemplo.com --user ana --password-stdin`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return login(a, url, user, name, password || passwordStdin, passwordStdin)
		},
	}
	f := cmd.Flags()
	f.StringVar(&url, "url", "", "endereço do servidor (padrão: o do `server up` da config)")
	f.StringVar(&user, "user", "admin", "usuário")
	f.StringVar(&name, "name", defaultTokenName(), "nome do token (aparece em `arkflix tokens`)")
	f.BoolVar(&password, "password", false, "entra com usuário e senha pela API (pergunta a senha)")
	f.BoolVar(&passwordStdin, "password-stdin", false, "como --password, lendo a senha da entrada")
	return cmd
}

func login(a *app.App, url, user, name string, withPassword, fromStdin bool) error {
	creds := &app.Credentials{URL: strings.TrimRight(url, "/")}
	if creds.URL == "" {
		u, port, err := a.Endpoint()
		if err != nil {
			return err
		}
		creds.URL, creds.TunnelPort = u, port
	}
	ctx := context.Background()
	var tok string
	if withPassword {
		pass, err := readSecret(a, "Senha de "+user, fromStdin)
		if err != nil {
			return err
		}
		cl, stop, err := a.Connect(creds.URL, creds.TunnelPort, "")
		if err != nil {
			return err
		}
		defer stop()
		var out tokenJSON
		if err := cl.Do(ctx, http.MethodPost, "/auth/login", nil,
			map[string]string{"username": user, "password": pass, "name": name}, &out); err != nil {
			if api.IsStatus(err, http.StatusUnauthorized) {
				return errors.New("usuário ou senha errados")
			}
			return err
		}
		tok = out.Token
	} else {
		var err error
		if tok, err = a.ServerToken(user, name); err != nil {
			return err
		}
	}
	cl, stop, err := a.Connect(creds.URL, creds.TunnelPort, tok)
	if err != nil {
		return err
	}
	defer stop()
	var me meJSON
	if err := cl.Do(ctx, http.MethodGet, "/me", nil, nil, &me); err != nil {
		return fmt.Errorf("o token não funcionou em %s: %w", where(creds), err)
	}
	creds.Token, creds.User, creds.Admin = tok, me.Name, me.Admin
	if err := a.SaveCredentials(creds); err != nil {
		return err
	}
	return a.Emit(map[string]any{"user": me, "url": creds.URL, "tunnelPort": creds.TunnelPort,
		"credentials": a.CredentialsPath()}, func() string {
		s := a.Out()
		role := "usuário"
		if me.Admin {
			role = "admin"
		}
		return s.Box("arkflix login", [][2]string{
			{"usuário", s.Bold(me.Name) + " " + s.Dim("("+role+")")},
			{"servidor", where(creds)},
			{"token", s.Dim(a.CredentialsPath() + " (600)")},
		})
	})
}

func where(c *app.Credentials) string {
	if c.URL != "" {
		return c.URL
	}
	return fmt.Sprintf("túnel SSH até a porta %d", c.TunnelPort)
}

// readSecret: senha escondida no terminal; fora dele (ou com stdin), uma linha da entrada.
func readSecret(a *app.App, title string, fromStdin bool) (string, error) {
	if !fromStdin && !a.JSON && ui.IsTerminal(a.Stdin) {
		var v string
		err := huh.NewForm(huh.NewGroup(huh.NewInput().Title(title).EchoMode(huh.EchoModePassword).Value(&v))).
			WithTheme(a.Err().Theme()).WithInput(a.Stdin).WithOutput(a.Stderr).WithWidth(ui.FormWidth(a.Stderr)).Run()
		if errors.Is(err, huh.ErrUserAborted) {
			return "", errors.New("cancelado")
		}
		return v, err
	}
	line, err := bufio.NewReader(a.Stdin).ReadString('\n')
	line = strings.TrimRight(line, "\r\n")
	if line == "" {
		if err != nil {
			return "", errors.New("senha vazia na entrada")
		}
		return "", errors.New("senha vazia")
	}
	return line, nil
}

func cmdLogout(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "logout",
		Short:   "revoga o token desta máquina e apaga o credentials.json",
		GroupID: "api",
		Args:    cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			if _, err := a.LoadCredentials(); errors.Is(err, os.ErrNotExist) {
				return a.Emit(map[string]any{"loggedOut": false}, func() string { return "já estava sem login" })
			}
			revoked := false
			if cl, stop, err := a.API(); err == nil {
				revoked = cl.Do(context.Background(), http.MethodDelete, "/tokens/current", nil, nil, nil) == nil
				stop()
			}
			if err := os.Remove(a.CredentialsPath()); err != nil {
				return err
			}
			return a.Emit(map[string]any{"loggedOut": true, "revoked": revoked}, func() string {
				if !revoked {
					return a.Out().Yellow("⚠") + " credentials.json apagado, mas não revoguei o token no servidor (arkflix tokens, de outra máquina)"
				}
				return a.Out().Green("✔") + " token revogado e credentials.json apagado"
			})
		},
	}
}

func cmdWhoami(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "whoami",
		Short:   "quem está logado e em qual servidor",
		GroupID: "api",
		Args:    cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			cl, stop, err := a.API()
			if err != nil {
				return err
			}
			defer stop()
			var me meJSON
			if err := cl.Do(context.Background(), http.MethodGet, "/me", nil, nil, &me); err != nil {
				return err
			}
			return a.Emit(map[string]any{"user": me, "url": cl.Base}, func() string {
				s := a.Out()
				role := "usuário"
				if me.Admin {
					role = "admin"
				}
				return fmt.Sprintf("%s %s %s", s.Bold(me.Name), s.Dim("("+role+")"), s.Dim(cl.Base))
			})
		},
	}
}

func cmdTokens(a *app.App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "tokens",
		Short:   "tokens de API do seu usuário: listar, criar (pra um agente) e revogar",
		GroupID: "api",
		Example: `arkflix tokens                  # lista (a marca ● é o desta máquina)
arkflix tokens new "agente da casa"   # imprime um token novo (anote)
arkflix tokens revoke 3f2a9c01b7de --yes`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/tokens", nil, nil)
				if err != nil {
					return err
				}
				var list []tokenJSON
				if err := decode(raw, &list); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][]string{}
					for _, t := range list {
						mark := " "
						if t.Current {
							mark = s.Green("●")
						}
						rows = append(rows, []string{mark + " " + t.ID, t.Name, day(t.Created), ago(t.LastUsed)})
					}
					return table(s, []string{"  id", "nome", "criado", "último uso"}, rows)
				})
			})
		},
	}
	cmd.AddCommand(&cobra.Command{
		Use:   "new [nome]",
		Short: "cria outro token pro mesmo usuário e imprime (só aparece agora)",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			name := "agente"
			if len(args) == 1 {
				name = args[0]
			}
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodPost, "/tokens", nil, map[string]string{"name": name})
				if err != nil {
					return err
				}
				var t tokenJSON
				if err := decode(raw, &t); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					return fmt.Sprintf("%s token %s (%s): %s\n  %s", s.Green("✔"), s.Bold(t.Name), t.ID, s.Yellow(t.Token),
						s.Dim("use com ARKFLIX_URL="+cl.Base+" ARKFLIX_TOKEN=<token> arkflix ..."))
				})
			})
		},
	})
	var yes bool
	revoke := &cobra.Command{
		Use:   "revoke <id>",
		Short: "revoga um token (o id de `arkflix tokens`; sem volta)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			if err := needYes(yes, "revogar o token não tem volta"); err != nil {
				return err
			}
			return withAPI(a, func(cl *api.Client) error {
				if err := cl.Do(context.Background(), http.MethodDelete, "/tokens/"+pathEscape(args[0]), nil, nil, nil); err != nil {
					return err
				}
				return a.Emit(map[string]any{"revoked": args[0]}, func() string { return a.Out().Green("✔") + " token " + args[0] + " revogado" })
			})
		},
	}
	revoke.Flags().BoolVar(&yes, "yes", false, "confirma")
	cmd.AddCommand(revoke)
	return cmd
}
