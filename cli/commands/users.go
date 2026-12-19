package commands

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/stack"
)

type userJSON struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Admin     bool    `json:"admin"`
	CreatedAt *string `json:"createdAt"`
	LastLogin *string `json:"lastLogin"`
}

// userByName acha o id pelo nome (a API trabalha com id).
func userByName(cl *api.Client, name string) (userJSON, error) {
	var list []userJSON
	if err := cl.Do(context.Background(), http.MethodGet, "/users", nil, nil, &list); err != nil {
		return userJSON{}, err
	}
	for _, u := range list {
		if strings.EqualFold(u.Name, name) || u.ID == name {
			return u, nil
		}
	}
	return userJSON{}, app.UsageError{Msg: "usuário não encontrado: " + name + " (arkflix users)"}
}

// newPassword: --generate, --password-stdin ou pergunta (no terminal).
func newPassword(a *app.App, user string, generate, fromStdin bool) (pass string, generated bool, err error) {
	if generate {
		return stack.Password(), true, nil
	}
	if pass, err = readSecret(a, "Senha de "+user, fromStdin); err != nil {
		return "", false, err
	}
	if len(pass) < 8 {
		return "", false, app.UsageError{Msg: "senha curta: pelo menos 8 caracteres"}
	}
	return pass, false, nil
}

func cmdUsers(a *app.App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "users",
		Short:   "usuários do servidor: listar, criar, trocar senha, papel e apagar (admin)",
		GroupID: "api",
		Example: `arkflix users
arkflix users add ana --generate           # senha aleatória, mostrada uma vez
echo "$SENHA" | arkflix users add ana --password-stdin --admin
arkflix users passwd ana --generate
arkflix users role ana admin
arkflix users rm ana --yes`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/users", nil, nil)
				if err != nil {
					return err
				}
				var list []userJSON
				if err := decode(raw, &list); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][]string{}
					for _, u := range list {
						role := "usuário"
						if u.Admin {
							role = s.Cyan("admin")
						}
						rows = append(rows, []string{u.Name, role, ago(u.LastLogin), day(u.CreatedAt)})
					}
					return table(s, []string{"nome", "papel", "último login", "criado"}, rows)
				})
			})
		},
	}

	var admin, generate, stdin bool
	add := &cobra.Command{
		Use:   "add <nome>",
		Short: "cria usuário (--generate, --password-stdin ou pergunta a senha)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			pass, gen, err := newPassword(a, args[0], generate, stdin)
			if err != nil {
				return err
			}
			return withAPI(a, func(cl *api.Client) error {
				var u userJSON
				if err := cl.Do(context.Background(), http.MethodPost, "/users", nil,
					map[string]any{"name": args[0], "password": pass, "admin": admin}, &u); err != nil {
					return err
				}
				out := map[string]any{"user": u}
				if gen {
					out["password"] = pass
				}
				return a.Emit(out, func() string { return passwordLine(a, "usuário "+u.Name+" criado", pass, gen) })
			})
		},
	}
	add.Flags().BoolVar(&admin, "admin", false, "administrador")
	add.Flags().BoolVar(&generate, "generate", false, "gera uma senha aleatória")
	add.Flags().BoolVar(&stdin, "password-stdin", false, "lê a senha da entrada")

	var pGenerate, pStdin bool
	passwd := &cobra.Command{
		Use:   "passwd <nome>",
		Short: "troca a senha",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			pass, gen, err := newPassword(a, args[0], pGenerate, pStdin)
			if err != nil {
				return err
			}
			return withAPI(a, func(cl *api.Client) error {
				u, err := userByName(cl, args[0])
				if err != nil {
					return err
				}
				if err := cl.Do(context.Background(), http.MethodPatch, "/users/"+pathEscape(u.ID), nil,
					map[string]any{"password": pass}, nil); err != nil {
					return err
				}
				out := map[string]any{"user": u.Name}
				if gen {
					out["password"] = pass
				}
				return a.Emit(out, func() string { return passwordLine(a, "senha de "+u.Name+" trocada", pass, gen) })
			})
		},
	}
	passwd.Flags().BoolVar(&pGenerate, "generate", false, "gera uma senha aleatória")
	passwd.Flags().BoolVar(&pStdin, "password-stdin", false, "lê a senha da entrada")

	role := &cobra.Command{
		Use:       "role <nome> <admin|user>",
		Short:     "muda o papel (o último admin não perde o papel)",
		Args:      cobra.ExactArgs(2),
		ValidArgs: []string{"admin", "user"},
		RunE: func(c *cobra.Command, args []string) error {
			if args[1] != "admin" && args[1] != "user" {
				return app.UsageError{Msg: "papel é admin ou user"}
			}
			return withAPI(a, func(cl *api.Client) error {
				u, err := userByName(cl, args[0])
				if err != nil {
					return err
				}
				var out userJSON
				if err := cl.Do(context.Background(), http.MethodPatch, "/users/"+pathEscape(u.ID), nil,
					map[string]any{"admin": args[1] == "admin"}, &out); err != nil {
					return err
				}
				return a.Emit(out, func() string { return a.Out().Green("✔") + " " + out.Name + " agora é " + args[1] })
			})
		},
	}

	var yes bool
	rm := &cobra.Command{
		Use:   "rm <nome>",
		Short: "apaga o usuário (nem você mesmo nem o último admin)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			if err := needYes(yes, "apagar usuário"); err != nil {
				return err
			}
			return withAPI(a, func(cl *api.Client) error {
				u, err := userByName(cl, args[0])
				if err != nil {
					return err
				}
				if err := cl.Do(context.Background(), http.MethodDelete, "/users/"+pathEscape(u.ID), nil, nil, nil); err != nil {
					return err
				}
				return a.Emit(map[string]any{"deleted": u.Name}, func() string { return a.Out().Green("✔") + " " + u.Name + " apagado" })
			})
		},
	}
	rm.Flags().BoolVar(&yes, "yes", false, "confirma")
	cmd.AddCommand(add, passwd, role, rm)
	return cmd
}

func passwordLine(a *app.App, done, pass string, generated bool) string {
	s := a.Out()
	if generated {
		return fmt.Sprintf("%s %s: senha %s %s", s.Green("✔"), done, s.Yellow(pass), s.Dim("(anote: só aparece agora)"))
	}
	return s.Green("✔") + " " + done
}

// ---------------------------------------------------------------- listas

func cmdLists(a *app.App) *cobra.Command {
	type listJSON struct {
		ID    string     `json:"id"`
		Name  string     `json:"name"`
		Count int        `json:"count"`
		Kinds []string   `json:"kinds"`
		Items []itemJSON `json:"items"`
	}
	cmd := &cobra.Command{
		Use:     "lists",
		Short:   "suas listas (valem em todo cliente): ver, criar, pôr e tirar itens",
		GroupID: "api",
		Example: `arkflix lists
arkflix lists show <id>
arkflix lists new "Clássicos"
arkflix lists add <id> <item-id>...
arkflix lists remove <id> <item-id>
arkflix lists rm <id> --yes`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/lists", nil, nil)
				if err != nil {
					return err
				}
				var list []listJSON
				if err := decode(raw, &list); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][]string{}
					for _, l := range list {
						rows = append(rows, []string{s.Dim(l.ID), l.Name, fmt.Sprintf("%d (%s)", l.Count, strings.Join(l.Kinds, ", "))})
					}
					return table(s, []string{"id", "nome", "itens"}, rows)
				})
			})
		},
	}
	show := &cobra.Command{
		Use: "show <id>", Short: "a lista com os itens", Args: cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/lists/"+pathEscape(args[0]), nil, nil)
				if err != nil {
					return err
				}
				var l listJSON
				if err := decode(raw, &l); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][]string{}
					for _, it := range l.Items {
						rows = append(rows, []string{s.Dim(it.ID), it.Kind, itemLabel(it)})
					}
					return s.Title(l.Name) + "\n" + table(s, []string{"id", "tipo", "nome"}, rows)
				})
			})
		},
	}
	newList := &cobra.Command{
		Use: "new <nome>", Short: "cria uma lista", Args: cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodPost, "/lists", nil, map[string]any{"name": args[0]})
				if err != nil {
					return err
				}
				var l listJSON
				if err := decode(raw, &l); err != nil {
					return err
				}
				return a.Emit(raw, func() string { return a.Out().Green("✔") + " lista " + l.Name + " criada: " + l.ID })
			})
		},
	}
	addItems := &cobra.Command{
		Use: "add <lista> <item>...", Short: "põe itens na lista", Args: cobra.MinimumNArgs(2),
		RunE: func(c *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodPost, "/lists/"+pathEscape(args[0])+"/items", nil, map[string]any{"ids": args[1:]})
				if err != nil {
					return err
				}
				return a.Emit(raw, func() string { return a.Out().Green("✔") + fmt.Sprintf(" %d item(ns) na lista", len(args)-1) })
			})
		},
	}
	remove := &cobra.Command{
		Use: "remove <lista> <item>", Short: "tira um item da lista", Args: cobra.ExactArgs(2),
		RunE: func(c *cobra.Command, args []string) error {
			return simple(a, http.MethodDelete, "/lists/"+pathEscape(args[0])+"/items/"+pathEscape(args[1]), "item tirado da lista")
		},
	}
	var yes bool
	rm := &cobra.Command{
		Use: "rm <lista>", Short: "apaga a lista (os itens continuam no acervo)", Args: cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			if err := needYes(yes, "apagar a lista"); err != nil {
				return err
			}
			return simple(a, http.MethodDelete, "/lists/"+pathEscape(args[0]), "lista apagada")
		},
	}
	rm.Flags().BoolVar(&yes, "yes", false, "confirma")
	cmd.AddCommand(show, newList, addItems, remove, rm)
	return cmd
}
