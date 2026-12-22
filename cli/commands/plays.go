package commands

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
)

type playJSON struct {
	At       time.Time `json:"at"`
	User     string    `json:"user"`
	ItemID   string    `json:"itemId"`
	Library  string    `json:"library"`
	Name     string    `json:"name"`
	Event    string    `json:"event"`
	Position float64   `json:"position"`
	Client   string    `json:"client"`
}

var playEvents = map[string]string{"start": "tocou", "done": "contou", "stop": "parou"}

func cmdPlays(a *app.App) *cobra.Command {
	var user, library string
	var days, limit int
	cmd := &cobra.Command{
		Use:     "plays",
		Short:   "log de uso: o que cada usuário tocou, quando e por qual app",
		GroupID: "api",
		Long: "Do mais novo pro mais antigo. Cada um vê o seu; o admin vê todos ou\n" +
			"um só com --user. tocou = começou, contou = virou execução, parou = saiu\n" +
			"do vídeo (com a posição).",
		Example: `arkflix plays                          # os últimos 100
arkflix plays --user ana --days 7
arkflix plays --library music --limit 30
arkflix plays --json`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if days < 0 || limit < 0 {
				return app.UsageError{Msg: "--days e --limit são números a partir de 1"}
			}
			q := url.Values{}
			if user != "" {
				q.Set("user", user)
			}
			if library != "" {
				q.Set("library", library)
			}
			if days > 0 {
				q.Set("days", strconv.Itoa(days))
			}
			if limit > 0 {
				q.Set("limit", strconv.Itoa(limit))
			}
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/plays", q, nil)
				if err != nil {
					return err
				}
				var page struct{ Items []playJSON }
				if err := decode(raw, &page); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					rows := [][]string{}
					for _, p := range page.Items {
						event := playEvents[p.Event]
						if event == "" {
							event = p.Event
						}
						if p.Event == "stop" && p.Position > 0 {
							event += " em " + clock(int(p.Position))
						}
						rows = append(rows, []string{p.At.Local().Format("02/01 15:04"), p.User, event, p.Library, p.Client, p.Name})
					}
					return table(a.Out(), []string{"quando", "usuário", "evento", "acervo", "app", "o quê"}, rows)
				})
			})
		},
	}
	cmd.Flags().StringVar(&user, "user", "", "só deste usuário (admin)")
	cmd.Flags().StringVar(&library, "library", "", "só deste acervo: music, movies, shows ou games")
	cmd.Flags().IntVar(&days, "days", 0, "só dos últimos N dias")
	cmd.Flags().IntVar(&limit, "limit", 0, "quantos (padrão 100, até 1000)")
	return cmd
}
