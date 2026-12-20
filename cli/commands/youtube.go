package commands

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// named é o que se escolhe pelo id ou por um pedaço do nome (canal, playlist).
type named struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Videos   int    `json:"videos"`
	Count    int    `json:"count"`
	Error    string `json:"error"`
	SyncedAt string `json:"syncedAt"`
}

// pick acha em path o item de id ou nome igual; senão, o único que contém o texto.
func pick(cl *api.Client, path, what, want string) (named, error) {
	var list []named
	if err := cl.Do(context.Background(), http.MethodGet, path, nil, nil, &list); err != nil {
		return named{}, err
	}
	var found []named
	for _, n := range list {
		if n.ID == want || strings.EqualFold(n.Title, want) {
			return n, nil
		}
		if strings.Contains(strings.ToLower(n.Title), strings.ToLower(want)) {
			found = append(found, n)
		}
	}
	switch len(found) {
	case 0:
		return named{}, fmt.Errorf("%s não existe: %s", what, want)
	case 1:
		return found[0], nil
	}
	names := make([]string, len(found))
	for i, n := range found {
		names[i] = n.Title
	}
	return named{}, app.UsageError{Msg: what + " ambíguo (" + want + "): " + strings.Join(names, ", ")}
}

func clock(seconds int) string {
	if seconds <= 0 {
		return "—"
	}
	h, m, s := seconds/3600, seconds/60%60, seconds%60
	if h > 0 {
		return fmt.Sprintf("%d:%02d:%02d", h, m, s)
	}
	return fmt.Sprintf("%d:%02d", m, s)
}

func cmdYouTube(a *app.App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "youtube",
		Short:   "seus canais do YouTube, sem algoritmo: vídeos novos e playlists",
		GroupID: "api",
		Example: `arkflix youtube
arkflix youtube connect
arkflix youtube videos --days 2
arkflix youtube videos "edição" --channel "nome do canal"
arkflix youtube playlist "Ver depois"
arkflix youtube save https://youtu.be/... --playlist "Ver depois"`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/youtube", nil, nil)
				if err != nil {
					return err
				}
				var st youtubeState
				if err := decode(raw, &st); err != nil {
					return err
				}
				return a.Emit(raw, func() string { return st.text(a.Out()) })
			})
		},
	}
	cmd.AddCommand(youtubeConnect(a), youtubeDisconnect(a), youtubeSync(a), youtubeVideos(a),
		youtubeNamed(a, "channels", "os canais da conta", "/youtube/channels", "vídeos"),
		youtubeNamed(a, "playlists", "as playlists da conta", "/youtube/playlists", "itens"),
		youtubePlaylist(a), youtubeSave(a), youtubeUnsave(a))
	return cmd
}

type youtubeState struct {
	Connected, Running         bool
	SyncedAt, ExpiresAt, Error string
	Channels, Failing, Videos  int
}

func (st youtubeState) text(s ui.Style) string {
	if !st.Connected {
		return "conta não conectada: arkflix youtube connect"
	}
	synced := ago(&st.SyncedAt)
	if st.Running {
		synced = "rodando agora"
	}
	rows := [][2]string{{"canais", strconv.Itoa(st.Channels)}, {"vídeos", strconv.Itoa(st.Videos)}, {"última busca", synced}}
	if st.Failing > 0 {
		rows = append(rows, [2]string{"canais com falha", s.Yellow(strconv.Itoa(st.Failing))})
	}
	if st.ExpiresAt != "" {
		rows = append(rows, [2]string{"login vence em", day(&st.ExpiresAt)})
	}
	if st.Error != "" {
		rows = append(rows, [2]string{"erro", s.Red(st.Error)})
	}
	return s.Box("YouTube", rows)
}

func youtubeConnect(a *app.App) *cobra.Command {
	var stdin bool
	cmd := &cobra.Command{
		Use: "connect", Short: "conecta a conta: mostra o link do Google pra abrir no navegador", Args: cobra.NoArgs,
		Long: "Mostra o link do Google; a conta fica conectada quando você autoriza no navegador.\n" +
			"Com --token-stdin, usa um refresh token que já existe (do mesmo app do Google do servidor).",
		RunE: func(*cobra.Command, []string) error {
			if stdin {
				token, err := readSecret(a, "Refresh token", true)
				if err != nil {
					return err
				}
				return withAPI(a, func(cl *api.Client) error {
					if err := cl.Do(context.Background(), http.MethodPut, "/youtube/account", nil, map[string]string{"refreshToken": token}, nil); err != nil {
						return err
					}
					return a.Emit(map[string]any{"ok": true}, func() string { return a.Out().Green("✔") + " YouTube conectado" })
				})
			}
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodPost, "/youtube/login", nil, nil)
				if err != nil {
					return err
				}
				var out struct{ URL string }
				if err := decode(raw, &out); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					return "Abra no navegador e autorize (vale 10 minutos):\n" + out.URL + "\n" + a.Out().Dim("Depois: arkflix youtube")
				})
			})
		},
	}
	cmd.Flags().BoolVar(&stdin, "token-stdin", false, "lê um refresh token da entrada")
	return cmd
}

func youtubeDisconnect(a *app.App) *cobra.Command {
	var yes bool
	cmd := &cobra.Command{
		Use: "disconnect", Short: "desconecta a conta (nada muda no YouTube)", Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if err := needYes(yes, "desconectar o YouTube"); err != nil {
				return err
			}
			return simple(a, http.MethodDelete, "/youtube/account", "conta desconectada")
		},
	}
	cmd.Flags().BoolVar(&yes, "yes", false, "confirma")
	return cmd
}

func youtubeSync(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use: "sync", Short: "busca os vídeos novos agora (sozinho, é a cada 3 horas)", Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			return simple(a, http.MethodPost, "/youtube/sync", "sincronizando em segundo plano")
		},
	}
}

func youtubeVideos(a *app.App) *cobra.Command {
	var channel string
	var days, limit, offset int
	var shorts bool
	cmd := &cobra.Command{
		Use: "videos [texto]", Short: "vídeos dos seus canais, do mais novo pro mais antigo", Args: cobra.MaximumNArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				q := url.Values{"limit": {strconv.Itoa(limit)}, "offset": {strconv.Itoa(offset)}}
				if len(args) > 0 {
					q.Set("q", args[0])
				}
				if days > 0 {
					q.Set("days", strconv.Itoa(days))
				}
				if shorts {
					q.Set("shorts", "1")
				}
				if channel != "" {
					ch, err := pick(cl, "/youtube/channels", "canal", channel)
					if err != nil {
						return err
					}
					q.Set("channel", ch.ID)
				}
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/youtube/videos", q, nil)
				if err != nil {
					return err
				}
				var out struct {
					Total int
					Items []struct {
						ID, Title, Channel, PublishedAt string
						Seconds                         int
						Short                           bool
					}
				}
				if err := decode(raw, &out); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s, rows := a.Out(), [][]string{}
					for _, v := range out.Items {
						length := clock(v.Seconds)
						if v.Short {
							length = "short"
						}
						rows = append(rows, []string{s.Dim(v.ID), ago(&v.PublishedAt), length, v.Channel, v.Title})
					}
					return table(s, []string{"id", "há", "duração", "canal", "título"}, rows) +
						"\n" + s.Dim(fmt.Sprintf("%d de %d", len(out.Items), out.Total))
				})
			})
		},
	}
	f := cmd.Flags()
	f.StringVar(&channel, "channel", "", "só este canal (id ou pedaço do nome; traz os shorts)")
	f.IntVar(&days, "days", 0, "só os últimos N dias")
	f.BoolVar(&shorts, "shorts", false, "inclui os shorts")
	f.IntVar(&limit, "limit", 24, "quantos (até 200)")
	f.IntVar(&offset, "offset", 0, "pula os primeiros N")
	return cmd
}

func youtubeNamed(a *app.App, use, short, path, count string) *cobra.Command {
	return &cobra.Command{
		Use: use, Short: short, Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, path, nil, nil)
				if err != nil {
					return err
				}
				var list []named
				if err := decode(raw, &list); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s, rows := a.Out(), [][]string{}
					for _, n := range list {
						title := n.Title
						if n.Error != "" {
							title += " " + s.Yellow("("+n.Error+")")
						}
						rows = append(rows, []string{s.Dim(n.ID), strconv.Itoa(n.Videos + n.Count), title})
					}
					return table(s, []string{"id", count, "nome"}, rows)
				})
			})
		},
	}
}

func youtubePlaylist(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use: "playlist <id|nome>", Short: "os vídeos de uma playlist", Args: cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				p, err := pick(cl, "/youtube/playlists", "playlist", args[0])
				if err != nil {
					return err
				}
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/youtube/playlists/"+pathEscape(p.ID), nil, nil)
				if err != nil {
					return err
				}
				var out struct {
					Items []struct{ ID, Title, Channel, AddedAt string }
				}
				if err := decode(raw, &out); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s, rows := a.Out(), [][]string{}
					for _, v := range out.Items {
						rows = append(rows, []string{s.Dim(v.ID), day(&v.AddedAt), v.Channel, v.Title})
					}
					return s.Title(p.Title) + "\n" + table(s, []string{"id", "salvo", "canal", "título"}, rows)
				})
			})
		},
	}
}

func youtubeSave(a *app.App) *cobra.Command {
	var playlist string
	cmd := &cobra.Command{
		Use: "save <link|id>", Short: "salva um vídeo numa playlist (muda a sua conta do YouTube)", Args: cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				p, err := pick(cl, "/youtube/playlists", "playlist", playlist)
				if err != nil {
					return err
				}
				var out struct {
					ID    string `json:"id"`
					Added bool   `json:"added"`
				}
				if err := cl.Do(context.Background(), http.MethodPost, "/youtube/playlists/"+pathEscape(p.ID)+"/videos", nil, map[string]string{"video": args[0]}, &out); err != nil {
					return err
				}
				raw, _ := json.Marshal(out)
				return a.Emit(json.RawMessage(raw), func() string {
					if !out.Added {
						return "já estava em " + p.Title
					}
					return a.Out().Green("✔") + " salvo em " + p.Title
				})
			})
		},
	}
	cmd.Flags().StringVar(&playlist, "playlist", "", "a playlist (id ou pedaço do nome)")
	cmd.MarkFlagRequired("playlist")
	return cmd
}

func youtubeUnsave(a *app.App) *cobra.Command {
	var playlist string
	var yes bool
	cmd := &cobra.Command{
		Use: "unsave <id>", Short: "tira um vídeo de uma playlist (muda a sua conta do YouTube)", Args: cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			if err := needYes(yes, "tirar da playlist"); err != nil {
				return err
			}
			return withAPI(a, func(cl *api.Client) error {
				p, err := pick(cl, "/youtube/playlists", "playlist", playlist)
				if err != nil {
					return err
				}
				if err := cl.Do(context.Background(), http.MethodDelete, "/youtube/playlists/"+pathEscape(p.ID)+"/videos/"+pathEscape(args[0]), nil, nil, nil); err != nil {
					return err
				}
				return a.Emit(map[string]any{"ok": true}, func() string { return a.Out().Green("✔") + " tirado de " + p.Title })
			})
		},
	}
	cmd.Flags().StringVar(&playlist, "playlist", "", "a playlist (id ou pedaço do nome)")
	cmd.Flags().BoolVar(&yes, "yes", false, "confirma")
	cmd.MarkFlagRequired("playlist")
	return cmd
}
