package commands

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
)

// Comandos que falam com a API do servidor (precisam de `arkflix login`).

type statusJSON struct {
	Version   string `json:"version"`
	Writable  bool   `json:"writable"`
	Libraries []struct {
		ID, Name  string
		Count     int
		Episodes  *int
		Albums    *int
		Artists   *int
		Platforms *int
		Online    bool
	} `json:"libraries"`
	Scan struct {
		Running    bool    `json:"running"`
		FinishedAt *string `json:"finishedAt"`
		Count      int     `json:"count"`
		Error      string  `json:"error"`
	} `json:"scan"`
	Metadata struct {
		Enabled, TMDB, Running bool
		Pending                int
		Error                  string
	} `json:"metadata"`
	Sessions []struct {
		User, Client, Device string
		LastSeen             *string
	} `json:"sessions"`
}

func getStatus(cl *api.Client) ([]byte, statusJSON, error) {
	var st statusJSON
	raw, err := cl.Raw(context.Background(), http.MethodGet, "/status", nil, nil)
	if err == nil {
		err = decode(raw, &st)
	}
	return raw, st, err
}

func cmdStatus(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "status",
		Short:   "bibliotecas, scan, metadados e quem está usando (admin)",
		GroupID: "api",
		Args:    cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, st, err := getStatus(cl)
				if err != nil {
					return err
				}
				return a.Emit(raw, func() string { return statusText(a, cl, st) })
			})
		},
	}
}

func statusText(a *app.App, cl *api.Client, st statusJSON) string {
	s := a.Out()
	ok := func(b bool, yes, no string) string {
		if b {
			return s.Green("✔ ") + yes
		}
		return s.Yellow("⚠ ") + no
	}
	rows := [][2]string{{"servidor", cl.Base + " " + s.Dim("v"+st.Version)}, {"escrita", ok(st.Writable, "liga", "só leitura")}}
	for _, l := range st.Libraries {
		n := strconv.Itoa(l.Count)
		switch {
		case l.Episodes != nil:
			n += fmt.Sprintf(" séries, %d episódios", *l.Episodes)
		case l.Albums != nil:
			n += fmt.Sprintf(" faixas, %d álbuns", *l.Albums)
		case l.Platforms != nil:
			n += fmt.Sprintf(" ROMs, %d consoles", *l.Platforms)
		}
		rows = append(rows, [2]string{l.Name, ok(l.Online, n, n+" (pasta fora do ar)")})
	}
	scan := "último " + ago(st.Scan.FinishedAt) + fmt.Sprintf(", %d itens", st.Scan.Count)
	if st.Scan.Running {
		scan = s.Cyan("rodando agora")
	}
	if st.Scan.Error != "" {
		scan += " " + s.Red(st.Scan.Error)
	}
	rows = append(rows, [2]string{"scan", scan})
	meta := "desligados"
	if st.Metadata.Enabled {
		meta = fmt.Sprintf("%d pendentes", st.Metadata.Pending)
		if st.Metadata.Running {
			meta += ", buscando"
		}
		if !st.Metadata.TMDB {
			meta += s.Dim(" (sem chave do TMDB)")
		}
	}
	rows = append(rows, [2]string{"metadados", meta})
	var who []string
	for _, x := range st.Sessions {
		who = append(who, fmt.Sprintf("%s (%s, %s)", x.User, x.Client, ago(x.LastSeen)))
	}
	rows = append(rows, [2]string{"usando", app.JoinOr(who, s.Dim("ninguém"))})
	return s.Box("arkflix status", rows)
}

func cmdMetrics(a *app.App) *cobra.Command {
	var containers, disk bool
	cmd := &cobra.Command{
		Use:     "metrics",
		Short:   "processo, banco, disco, acervo (por tipo, maiores itens) e uso do servidor (admin)",
		GroupID: "api",
		Long: "Números da API (/api/v1/metrics): espaço por tipo de mídia e por biblioteca e os\n" +
			"maiores filmes, séries, álbuns e consoles (do banco, rápido).\n" +
			"--disk mede as pastas de verdade no servidor (bibliotecas, escondidos, caches,\n" +
			"saves): lento em acervo grande. --containers junta CPU e memória do Docker (SSH).",
		Example: "arkflix metrics\narkflix metrics --disk\narkflix metrics --containers --json",
		Args:    cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				var q url.Values
				if disk {
					q = url.Values{"disk": {"1"}}
					cl.HTTP.Timeout = 30 * time.Minute // percorre o acervo inteiro
				}
				var sp interface{ End(bool, string) }
				if disk && !a.JSON {
					sp = a.Err().Spin(a.Stderr, "medindo as pastas no servidor")
				}
				var m map[string]any
				err := cl.Do(context.Background(), http.MethodGet, "/metrics", q, nil, &m)
				if sp != nil {
					sp.End(err == nil, "pastas medidas")
				}
				if err != nil {
					return err
				}
				if containers {
					stats, err := dockerStats(a)
					if err != nil {
						return err
					}
					m["containers"] = stats
				}
				return a.Emit(m, func() string { return metricsText(a, m) })
			})
		},
	}
	cmd.Flags().BoolVar(&containers, "containers", false, "CPU e memória dos contêineres (docker stats, por SSH)")
	cmd.Flags().BoolVar(&disk, "disk", false, "mede o tamanho real das pastas no servidor (lento)")
	return cmd
}

// dockerStats: uma leitura do `docker stats` dos contêineres do arkflix.
func dockerStats(a *app.App) ([]map[string]string, error) {
	if _, err := a.NeedServer(); err != nil {
		return nil, err
	}
	out, err := a.SSH(a.Sudo()+`docker stats --no-stream --format '{{.Name}}	{{.CPUPerc}}	{{.MemUsage}}	{{.MemPerc}}	{{.NetIO}}	{{.BlockIO}}'`, "")
	if err != nil {
		return nil, err
	}
	list := []map[string]string{}
	for line := range strings.SplitSeq(strings.TrimSpace(out), "\n") {
		f := strings.Split(line, "\t")
		if len(f) < 6 || !strings.HasPrefix(f[0], "arkflix") {
			continue
		}
		list = append(list, map[string]string{"name": f[0], "cpu": f[1], "memory": f[2], "memoryPercent": f[3], "net": f[4], "disk": f[5]})
	}
	return list, nil
}

func num(m map[string]any, path ...string) float64 {
	var cur any = m
	for _, p := range path {
		mm, ok := cur.(map[string]any)
		if !ok {
			return 0
		}
		cur = mm[p]
	}
	f, _ := cur.(float64)
	return f
}

// uptime: "3 d 4 h", "2 h 10 min", "5 min" ou "agora".
func uptime(d time.Duration) string {
	switch {
	case d >= 24*time.Hour:
		return fmt.Sprintf("%d d %d h", int(d.Hours())/24, int(d.Hours())%24)
	case d >= time.Hour:
		return fmt.Sprintf("%d h %d min", int(d.Hours()), int(d.Minutes())%60)
	case d >= time.Minute:
		return fmt.Sprintf("%d min", int(d.Minutes()))
	}
	return "agora"
}

func metricsText(a *app.App, m map[string]any) string {
	s := a.Out()
	rows := [][2]string{
		{"no ar há", uptime(time.Duration(num(m, "uptimeSeconds")) * time.Second)},
		{"processo", fmt.Sprintf("%s de heap, %.0f goroutines, %.0f CPUs", bytesHuman(num(m, "process", "heapBytes")),
			num(m, "process", "goroutines"), num(m, "process", "cpus"))},
		{"banco", bytesHuman(num(m, "database", "bytes"))},
		{"acervo", bytesHuman(num(m, "library", "mediaBytes"))},
		{"usuários", fmt.Sprintf("%.0f (%.0f ativos em 15 min), %.0f tokens de API", num(m, "users", "total"),
			num(m, "users", "activeLast15m"), num(m, "users", "apiTokens"))},
	}
	lib, _ := m["library"].(map[string]any)
	if counts, ok := lib["counts"].(map[string]any); ok {
		var parts []string
		for _, k := range []string{"movie", "series", "episode", "album", "track", "rom"} {
			if n, ok := counts[k].(float64); ok {
				parts = append(parts, fmt.Sprintf("%.0f %s", n, k))
			}
		}
		if len(parts) == 0 {
			parts = []string{"0"} // acervo vazio ({} do servidor), não uma linha em branco
		}
		rows = append(rows, [2]string{"itens", strings.Join(parts, ", ")})
	}
	if by, ok := lib["bytesByKind"].(map[string]any); ok {
		var parts []string
		for _, k := range []struct{ key, label string }{{"movie", "filmes"}, {"episode", "séries"},
			{"track", "música"}, {"rom", "jogos"}, {"firmware", "BIOS"}} {
			if n := num(by, k.key); n > 0 {
				parts = append(parts, k.label+" "+bytesHuman(n))
			}
		}
		if len(parts) > 0 {
			rows = append(rows, [2]string{"por tipo", strings.Join(parts, " · ")})
		}
	}
	if largest, ok := lib["largest"].(map[string]any); ok {
		for _, k := range []struct{ key, label string }{{"movies", "maiores filmes"}, {"series", "maiores séries"},
			{"albums", "maiores álbuns"}, {"platforms", "maiores consoles"}} {
			list, _ := largest[k.key].([]any)
			var parts []string
			for i, x := range list {
				if i == 3 {
					break
				}
				it, _ := x.(map[string]any)
				name, _ := it["name"].(string)
				parts = append(parts, clip(name, 28)+" "+s.Dim(bytesHuman(num(it, "bytes"))))
			}
			if len(parts) > 0 {
				rows = append(rows, [2]string{k.label, strings.Join(parts, ", ")})
			}
		}
	}
	if folders, ok := m["folders"].([]any); ok {
		for _, x := range folders {
			f, _ := x.(map[string]any)
			name, _ := f["name"].(string)
			rows = append(rows, [2]string{"pasta " + name, fmt.Sprintf("%s %s", bytesHuman(num(f, "bytes")),
				s.Dim(fmt.Sprintf("(%.0f arquivos)", num(f, "files"))))})
		}
	}
	if disks, ok := m["disks"].(map[string]any); ok {
		names := make([]string, 0, len(disks))
		for k := range disks {
			names = append(names, k)
		}
		sort.Strings(names)
		seen := map[string]bool{}
		for _, k := range names {
			d, _ := disks[k].(map[string]any)
			total, free := num(d, "total"), num(d, "free")
			key := fmt.Sprintf("%.0f/%.0f", total, free)
			if total == 0 || seen[key] {
				continue // pastas no mesmo disco: mostra uma vez
			}
			seen[key] = true
			pct := (total - free) / total
			rows = append(rows, [2]string{"disco " + k, fmt.Sprintf("%s %.0f%% usado, %s livres de %s", s.Bar(pct*100, 12), pct*100, bytesHuman(free), bytesHuman(total))})
		}
	}
	if cs, ok := m["containers"].([]map[string]string); ok {
		for _, c := range cs {
			rows = append(rows, [2]string{c["name"], fmt.Sprintf("CPU %s, memória %s", c["cpu"], c["memory"])})
		}
	}
	return s.Box("arkflix metrics", rows)
}

func cmdScan(a *app.App) *cobra.Command {
	var wait bool
	cmd := &cobra.Command{
		Use:     "scan",
		Short:   "relê as pastas do servidor (admin); --wait espera terminar",
		GroupID: "api",
		Args:    cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				if err := cl.Do(context.Background(), http.MethodPost, "/scan", nil, nil, nil); err != nil {
					return err
				}
				if !wait {
					return a.Emit(map[string]any{"started": true}, func() string { return a.Out().Green("✔") + " scan disparado" })
				}
				var sp interface{ End(bool, string) }
				if !a.JSON {
					sp = a.Err().Spin(a.Stderr, "scan rodando")
				}
				time.Sleep(time.Second)
				for range 1800 {
					raw, st, err := getStatus(cl)
					if err != nil {
						return err
					}
					if !st.Scan.Running {
						if sp != nil {
							sp.End(st.Scan.Error == "", fmt.Sprintf("scan terminou: %d itens", st.Scan.Count))
						}
						if st.Scan.Error != "" {
							return fmt.Errorf("scan: %s", st.Scan.Error)
						}
						return a.Emit(raw, nil)
					}
					time.Sleep(time.Second)
				}
				return fmt.Errorf("scan ainda rodando depois de 30 min")
			})
		},
	}
	cmd.Flags().BoolVar(&wait, "wait", false, "espera o scan terminar")
	return cmd
}

// ---------------------------------------------------------------- acervo

type itemJSON struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"`
	Name       string `json:"name"`
	Year       int    `json:"year"`
	Platform   string `json:"platform"`
	SeriesName string `json:"seriesName"`
}

func itemLabel(it itemJSON) string {
	name := it.Name
	if it.SeriesName != "" {
		name = it.SeriesName + " · " + name
	}
	if it.Year > 0 {
		name += fmt.Sprintf(" (%d)", it.Year)
	}
	if it.Platform != "" && it.Kind == "rom" {
		name += " [" + it.Platform + "]"
	}
	return name
}

func cmdMedia(a *app.App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "media",
		Short:   "o acervo no servidor: buscar, ver, enviar, atualizar, esconder e restaurar",
		GroupID: "api",
		Example: `arkflix media search matrix
arkflix media search --kind rom --platform snes --limit 200 --json
arkflix media info 5f1c...                  # id da busca
arkflix media upload filme.mkv --kind movie --title "Nome" --year 1999
arkflix media hide 5f1c... --yes           # tira do acervo (dá pra restaurar)
arkflix media hidden                       # o que está escondido`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error { return c.Help() },
	}
	cmd.AddCommand(cmdMediaSearch(a), cmdMediaInfo(a), cmdMediaUpload(a), cmdMediaRefresh(a),
		cmdMediaHide(a), cmdMediaHidden(a), cmdMediaRestore(a), cmdMediaPurge(a), cmdMediaPlatforms(a))
	return cmd
}

func cmdMediaSearch(a *app.App) *cobra.Command {
	var kind, parent, platform string
	var limit, offset int
	cmd := &cobra.Command{
		Use:   "search [texto]",
		Short: "busca no acervo (sem texto: lista)",
		Long: "kind: movie, series, season, episode, artist, album, track, platform, rom, firmware\n" +
			"(vários com vírgula). Sem kind: filmes, séries, artistas, álbuns e ROMs.\n" +
			"--parent lista os filhos (temporadas de uma série, episódios, faixas, ROMs).",
		Args: cobra.MaximumNArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			q := url.Values{}
			if len(args) == 1 {
				q.Set("q", args[0])
			}
			for k, v := range map[string]string{"kind": kind, "parent": parent, "platform": platform} {
				if v != "" {
					q.Set(k, v)
				}
			}
			q.Set("limit", strconv.Itoa(limit))
			q.Set("offset", strconv.Itoa(offset))
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/items", q, nil)
				if err != nil {
					return err
				}
				var res struct {
					Total int        `json:"total"`
					Items []itemJSON `json:"items"`
				}
				if err := decode(raw, &res); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][]string{}
					for _, it := range res.Items {
						rows = append(rows, []string{s.Dim(it.ID), it.Kind, itemLabel(it)})
					}
					foot := fmt.Sprintf("%d de %d", len(res.Items), res.Total)
					if offset+len(res.Items) < res.Total {
						foot += fmt.Sprintf(" (mais: --offset %d)", offset+len(res.Items))
					}
					return table(s, []string{"id", "tipo", "nome"}, rows) + "\n" + s.Dim(foot)
				})
			})
		},
	}
	f := cmd.Flags()
	f.StringVar(&kind, "kind", "", "tipo (movie, series, episode, album, track, rom...)")
	f.StringVar(&parent, "parent", "", "id do pai (filhos de uma série, álbum, console)")
	f.StringVar(&platform, "platform", "", "console (slug: snes, psx...)")
	f.IntVar(&limit, "limit", 50, "quantos (até 500)")
	f.IntVar(&offset, "offset", 0, "pula os primeiros")
	return cmd
}

func cmdMediaInfo(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "info <id>",
		Short: "detalhes de um item (caminho só pra admin)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/items/"+pathEscape(args[0]), nil, nil)
				if err != nil {
					return err
				}
				var d struct {
					Item     itemJSON `json:"item"`
					Library  string   `json:"library"`
					Overview string   `json:"overview"`
					Genres   []string `json:"genres"`
					Duration float64  `json:"duration"`
					Size     float64  `json:"size"`
					Width    int      `json:"width"`
					Height   int      `json:"height"`
					Children int      `json:"children"`
					Path     string   `json:"path"`
					Added    *string  `json:"addedAt"`
				}
				if err := decode(raw, &d); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][2]string{{"id", d.Item.ID}, {"tipo", d.Item.Kind + " " + s.Dim("("+d.Library+")")}}
					if len(d.Genres) > 0 {
						rows = append(rows, [2]string{"gêneros", strings.Join(d.Genres, ", ")})
					}
					if d.Duration > 0 {
						rows = append(rows, [2]string{"duração", (time.Duration(d.Duration) * time.Second).Round(time.Second).String()})
					}
					if d.Width > 0 {
						rows = append(rows, [2]string{"vídeo", fmt.Sprintf("%dx%d", d.Width, d.Height)})
					}
					if d.Size > 0 {
						rows = append(rows, [2]string{"tamanho", bytesHuman(d.Size)})
					}
					if d.Children > 0 {
						rows = append(rows, [2]string{"filhos", fmt.Sprintf("%d (arkflix media search --parent %s)", d.Children, d.Item.ID)})
					}
					if d.Path != "" {
						rows = append(rows, [2]string{"arquivo", d.Path})
					}
					rows = append(rows, [2]string{"no acervo", day(d.Added)})
					if d.Overview != "" {
						rows = append(rows, [2]string{"sinopse", s.Dim(clip(d.Overview, 160))})
					}
					return s.Box(itemLabel(d.Item), rows)
				})
			})
		},
	}
}

func clip(s string, n int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	if len(r) <= n {
		return string(r)
	}
	return string(r[:n-1]) + "…"
}

func cmdMediaUpload(a *app.App) *cobra.Command {
	f := map[string]*string{}
	var kind string
	var dry bool
	cmd := &cobra.Command{
		Use:   "upload <arquivo>...",
		Short: "envia arquivos pela API (sem SSH), pra pasta certa do acervo (admin)",
		Long: "kind: movie (--title, --year), episode (--series, --season, --episode, --title),\n" +
			"music (--folder Artista/Álbum), rom e bios (--platform), subtitle (--item, --lang).\n" +
			"Nunca sobrescreve; dispara o scan no fim. Pra muitos arquivos do HD, `arkflix sync`\n" +
			"(rsync) é mais rápido.",
		Example: `arkflix media upload filme.mkv --kind movie --title "Nome" --year 1999
arkflix media upload ep1.mkv ep2.mkv --kind episode --series "Série" --season 1
arkflix media upload jogo.sfc --kind rom --platform snes
arkflix media upload filme.pt-BR.srt --kind subtitle --item 5f1c... --lang pt-BR
arkflix media upload filme.mkv --kind movie --title "Nome" --dry-run   # só mostra`,
		Args: cobra.MinimumNArgs(1),
		RunE: func(c *cobra.Command, files []string) error {
			fields := map[string]string{"kind": kind}
			for k, v := range f {
				fields[k] = *v
			}
			for _, p := range files {
				if !app.Exists(p) || app.IsDir(p) {
					return app.UsageError{Msg: "arquivo não encontrado: " + p}
				}
			}
			if dry {
				sent := map[string]string{}
				for k, v := range fields {
					if v != "" {
						sent[k] = v
					}
				}
				return a.Emit(map[string]any{"dryRun": true, "fields": sent, "files": files}, func() string {
					return fmt.Sprintf("🧪 enviaria %d arquivo(s) como %s: %s (dry-run)", len(files), kind, strings.Join(files, ", "))
				})
			}
			return withAPI(a, func(cl *api.Client) error {
				if !a.JSON {
					a.Logf("%s enviando %d arquivo(s)...", a.Err().Cyan("↑"), len(files))
				}
				raw, err := cl.Upload(context.Background(), fields, files)
				if err != nil {
					return err
				}
				var res struct {
					Saved []string `json:"saved"`
				}
				_ = decode(raw, &res)
				// o servidor só vê o arquivo novo no próximo scan
				_ = cl.Do(context.Background(), http.MethodPost, "/scan", nil, nil, nil)
				return a.Emit(raw, func() string {
					s := a.Out()
					lines := []string{}
					for _, f := range res.Saved {
						lines = append(lines, s.Green("✔")+" "+f)
					}
					return strings.Join(lines, "\n") + "\n" + s.Dim("scan disparado: aparece no acervo em instantes")
				})
			})
		},
	}
	fl := cmd.Flags()
	fl.StringVar(&kind, "kind", "", "movie, episode, music, rom, bios ou subtitle (obrigatório)")
	fl.BoolVar(&dry, "dry-run", false, "só mostra o que enviaria")
	for _, k := range []struct{ name, help string }{
		{"title", "título (filme ou episódio)"}, {"year", "ano do filme"}, {"series", "série"},
		{"season", "temporada"}, {"episode", "número do episódio"}, {"folder", "pasta da música (Artista/Álbum)"},
		{"platform", "console (snes, psx...)"}, {"item", "id do filme/episódio da legenda"}, {"lang", "idioma da legenda (pt-BR)"},
	} {
		f[k.name] = fl.String(k.name, "", k.help)
	}
	_ = cmd.MarkFlagRequired("kind")
	return cmd
}

// simple: POST/DELETE sem corpo que só confirma.
func simple(a *app.App, method, path, done string) error {
	return withAPI(a, func(cl *api.Client) error {
		if err := cl.Do(context.Background(), method, path, nil, nil, nil); err != nil {
			return err
		}
		return a.Emit(map[string]any{"ok": true}, func() string { return a.Out().Green("✔") + " " + done })
	})
}

// confirm: ação que muda o acervo exige --yes fora do terminal (agente) ou pergunta.
func needYes(yes bool, what string) error {
	if !yes {
		return app.UsageError{Msg: what + ": confirme com --yes"}
	}
	return nil
}

func cmdMediaRefresh(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "refresh <id>",
		Short: "busca os metadados do item de novo (admin)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			return simple(a, http.MethodPost, "/items/"+pathEscape(args[0])+"/refresh", "metadados sendo buscados de novo")
		},
	}
}

func cmdMediaHide(a *app.App) *cobra.Command {
	var yes bool
	cmd := &cobra.Command{
		Use:   "hide <id>",
		Short: "esconde o item: move os arquivos pros escondidos (dá pra restaurar; admin)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			if err := needYes(yes, "esconder tira o item do acervo"); err != nil {
				return err
			}
			return simple(a, http.MethodPost, "/items/"+pathEscape(args[0])+"/hide", "escondido (arkflix media restore pra voltar)")
		},
	}
	cmd.Flags().BoolVar(&yes, "yes", false, "confirma")
	return cmd
}

func cmdMediaHidden(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "hidden",
		Short: "lista o que foi escondido (admin)",
		Args:  cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/hidden", nil, nil)
				if err != nil {
					return err
				}
				var res struct {
					Items []struct {
						ID, Kind, Name, HiddenBy string
						HiddenAt                 *string
					} `json:"items"`
				}
				if err := decode(raw, &res); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					s := a.Out()
					rows := [][]string{}
					for _, it := range res.Items {
						rows = append(rows, []string{s.Dim(it.ID), it.Kind, it.Name, it.HiddenBy + ", " + day(it.HiddenAt)})
					}
					return table(s, []string{"id", "tipo", "nome", "por"}, rows)
				})
			})
		},
	}
}

func cmdMediaRestore(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "restore <id>",
		Short: "devolve um escondido pro lugar (o id de `media hidden`; admin)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			return simple(a, http.MethodPost, "/hidden/"+pathEscape(args[0])+"/restore", "restaurado")
		},
	}
}

func cmdMediaPurge(a *app.App) *cobra.Command {
	var yes bool
	cmd := &cobra.Command{
		Use:   "purge <id>",
		Short: "apaga DE VEZ do disco um item escondido (sem volta; admin)",
		Args:  cobra.ExactArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			if err := needYes(yes, "apagar de vez não tem volta"); err != nil {
				return err
			}
			return simple(a, http.MethodDelete, "/hidden/"+pathEscape(args[0]), "apagado de vez")
		},
	}
	cmd.Flags().BoolVar(&yes, "yes", false, "confirma")
	return cmd
}

func cmdMediaPlatforms(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "platforms",
		Short: "consoles do acervo e quantas ROMs cada (admin)",
		Args:  cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return withAPI(a, func(cl *api.Client) error {
				raw, err := cl.Raw(context.Background(), http.MethodGet, "/platforms", nil, nil)
				if err != nil {
					return err
				}
				var list []struct {
					Slug, Name string
					Count      int
				}
				if err := decode(raw, &list); err != nil {
					return err
				}
				return a.Emit(raw, func() string {
					rows := [][]string{}
					for _, p := range list {
						rows = append(rows, []string{p.Slug, p.Name, strconv.Itoa(p.Count)})
					}
					return table(a.Out(), []string{"slug", "console", "ROMs"}, rows)
				})
			})
		},
	}
}
