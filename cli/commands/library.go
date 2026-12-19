package commands

import (
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/media"
	"github.com/stanleygomes/arkflix/cli/internal/sysinfo"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

func folderSize(dir string) int64 {
	var total int64
	_ = filepath.WalkDir(dir, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() {
			if info, err := d.Info(); err == nil {
				total += info.Size()
			}
		}
		return nil
	})
	return total
}

func cmdLibrary(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "library",
		Short:   "resumo do acervo no HD: espaço, filmes, séries, música, jogos",
		GroupID: "hd",
		Example: `arkflix library`,
		Args:    cobra.NoArgs,
		RunE:    func(*cobra.Command, []string) error { return a.Print(library(a)) },
	}
}

func library(a *app.App) (string, error) {
	root, err := a.NeedMediaRoot()
	if err != nil {
		return "", err
	}
	s := ui.New(a.Stdout)
	movies := media.VideosIn(filepath.Join(root, media.HDMovies))
	var moviesSize int64
	for _, m := range movies {
		moviesSize += media.FileSize(m)
	}
	shows := 0
	if entries, err := os.ReadDir(filepath.Join(root, media.HDShows)); err == nil {
		for _, e := range entries {
			if e.IsDir() {
				shows++
			}
		}
	}
	free, total := sysinfo.DiskUsage(root)
	used := 0.0
	if total > 0 {
		used = float64(total-free) / float64(total) * 100
	}
	rows := [][2]string{
		{"💽 disco", fmt.Sprintf("%s %s livres de %s", s.Bar(used, 16), s.Bold(media.HumanSize(float64(free))), media.HumanSize(float64(total)))},
		{"🎬 filmes", fmt.Sprintf("%s  %s", s.Bold(fmt.Sprint(len(movies))), s.Dim(media.HumanSize(float64(moviesSize))))},
		{"📺 séries", fmt.Sprintf("%s  %s", s.Bold(fmt.Sprint(shows)), s.Dim(media.HumanSize(float64(folderSize(filepath.Join(root, media.HDShows))))))},
	}
	if music := filepath.Join(root, media.HDMusic); app.IsDir(music) {
		rows = append(rows, [2]string{"🎵 música", s.Dim(media.HumanSize(float64(folderSize(music))))})
	}
	if roms := filepath.Join(root, media.HDGames, "roms"); app.IsDir(roms) {
		entries, _ := os.ReadDir(roms)
		var per []string
		count := 0
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			inner, _ := os.ReadDir(filepath.Join(roms, e.Name()))
			n := 0
			for _, i := range inner {
				if !strings.HasPrefix(i.Name(), ".") {
					n++ // 1 item = 1 jogo (PS1 é pasta com .cue + .bin)
				}
			}
			if n > 0 {
				per = append(per, fmt.Sprintf("%s %d", e.Name(), n))
				count += n
			}
		}
		sort.Strings(per)
		rows = append(rows, [2]string{"🎮 jogos", fmt.Sprintf("%s  %s", s.Bold(fmt.Sprint(count)),
			s.Dim(media.HumanSize(float64(folderSize(filepath.Join(root, media.HDGames))))))})
		if len(per) > 0 {
			rows = append(rows, [2]string{"", s.Dim(strings.Join(per, " · "))})
		}
	}
	out := s.Box("acervo em "+root, rows)
	if pending := media.VideosIn(root); len(pending) > 0 {
		out += fmt.Sprintf("\n%s %d na raiz esperando o %s:", s.Yellow("⏳"), len(pending), s.Bold("arkflix convert"))
		for _, p := range pending {
			out += "\n   · " + filepath.Base(p)
		}
	}
	return out, nil
}

func cmdDoctor(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "doctor",
		Short:   "confere e instala as dependências (yt-dlp, spotdl, ffmpeg...)",
		GroupID: "setup",
		Long:    "yt-dlp e spotdl instala com `uv tool install`; o resto diz como instalar.",
		Example: `arkflix doctor`,
		Args:    cobra.NoArgs,
		RunE:    func(*cobra.Command, []string) error { return a.Print(doctor(a)) },
	}
}

func doctor(a *app.App) (string, error) {
	s := ui.New(a.Stdout)
	uv, err := a.Exec.LookPath("uv")
	if err != nil {
		home, _ := os.UserHomeDir()
		uv = filepath.Join(home, ".local", "bin", "uv")
	}
	var rows [][2]string
	var manual []string
	have := func(bin string) bool { _, err := a.Exec.LookPath(bin); return err == nil }
	mark := func(ok bool, extra string) string {
		if ok {
			return s.Green("✔ ok")
		}
		return s.Red("✘ falta") + " " + s.Dim(extra)
	}
	// secretstorage: o --browser chrome lê os cookies no Linux
	for _, t := range [][2]string{{"yt-dlp", "yt-dlp[default,secretstorage]"}, {"spotdl", "spotdl"}} {
		if !have(t[0]) {
			a.Logf("📦 instalando %s (uv tool install)", t[1])
			if code, err := a.Exec.Run(uv, "tool", "install", t[1]); err != nil || code != 0 {
				manual = append(manual, "uv tool install '"+t[1]+"'")
			}
		}
		rows = append(rows, [2]string{t[0], mark(have(t[0]), "uv tool install '"+t[1]+"'")})
	}
	home, _ := os.UserHomeDir()
	deno := have("deno") || app.Exists(filepath.Join(home, ".config/spotdl/deno")) || app.Exists(filepath.Join(home, ".spotdl/deno"))
	if have("spotdl") && !deno {
		a.Logf("📦 baixando o Deno pro spotDL")
		if code, err := a.Exec.Run("spotdl", "--download-deno"); err != nil || code != 0 {
			manual = append(manual, "spotdl --download-deno")
		}
	}
	for _, t := range [][2]string{
		{"ffmpeg", "sudo apt install ffmpeg"}, {"ffprobe", "sudo apt install ffmpeg"},
		{"rsync", "sudo apt install rsync"}, {"ssh", "sudo apt install openssh-client"},
		{"node", "Node.js (o yt-dlp usa como runtime JS)"},
		{"7z", "sudo apt install 7zip (jogos em 7z/rar)"}, {"sshfs", "sudo apt install sshfs (mount)"},
	} {
		ok := have(t[0])
		if !ok {
			manual = append(manual, t[1])
		}
		rows = append(rows, [2]string{t[0], mark(ok, t[1])})
	}
	if root := a.Config().MediaRoot; root != "" {
		ok := app.IsDir(root)
		if !ok {
			manual = append(manual, "montar o HD em "+root)
		}
		rows = append(rows, [2]string{"HD", mark(ok, root)})
	}
	out := s.Box("arkflix doctor", rows)
	if len(manual) == 0 {
		return out + "\n" + s.Green("✔ tudo pronto"), nil
	}
	return out + "\n" + s.Yellow("Falta fazer:") + "\n  " + strings.Join(dedupe(manual), "\n  "), nil
}

func dedupe(items []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, i := range items {
		if !seen[i] {
			seen[i] = true
			out = append(out, i)
		}
	}
	return out
}

func cmdHealth(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "health",
		Short:   "os endereços configurados respondem 200? (só lê)",
		GroupID: "server",
		Long:    "Confere cada endereço de `health` na config (DNS, proxy e o app de uma vez).",
		Example: `arkflix health
arkflix config set health https://meuservidor/health,https://meuservidor/music/ping`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			return a.Print(health(a, &http.Client{Timeout: 20 * time.Second}))
		},
	}
}

func health(a *app.App, client *http.Client) (string, error) {
	urls := a.Config().Health
	if len(urls) == 0 {
		return "", fmt.Errorf("nenhum endereço pra conferir: arkflix config set health https://<servidor>/health")
	}
	s := ui.New(a.Stdout)
	var lines []string
	ok := 0
	for _, u := range urls {
		started := time.Now()
		status := ""
		resp, err := client.Get(u)
		if err != nil {
			status = "sem resposta"
		} else {
			resp.Body.Close()
			status = fmt.Sprint(resp.StatusCode)
		}
		ms := s.Dim(fmt.Sprintf("%dms", time.Since(started).Milliseconds()))
		if err == nil && resp.StatusCode == http.StatusOK {
			ok++
			lines = append(lines, fmt.Sprintf("%s %s %s", s.Green("✔"), u, ms))
		} else {
			lines = append(lines, fmt.Sprintf("%s %s → %s", s.Red("✘"), u, s.Red(status)))
		}
	}
	out := strings.Join(lines, "\n")
	if ok < len(urls) {
		return "", app.Failure(ok > 0, out)
	}
	return out, nil
}

func mountDir(a *app.App) string {
	if d := a.Config().MountDir; d != "" {
		return d
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Games", "arkflix")
}

func cmdMount(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "mount",
		Short:   "monta os jogos do servidor numa pasta local (só leitura)",
		GroupID: "server",
		Long: "sshfs só leitura: o emulador abre sem copiar nada e não consegue mudar\n" +
			"nem apagar nada lá. Save fica no PC. Aponte o ES-DE pra <pasta>/roms.",
		Example: `arkflix mount                          # em ~/Games/arkflix
arkflix umount`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error { return a.Print(mount(a)) },
	}
}

func mount(a *app.App) (string, error) {
	c, err := a.NeedServer()
	if err != nil {
		return "", err
	}
	if err := a.RequireBins("sshfs"); err != nil {
		return "", fmt.Errorf("sshfs não instalado (sudo apt install sshfs)")
	}
	dir := mountDir(a)
	if app.IsDir(dir) && sysinfo.IsMountPoint(dir) {
		return "🎮 já montado em " + dir, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	// reconnect + keepalive: o notebook dorme e a rede cai; cache lista rápido
	if _, err := a.Exec.Output(nil, "sshfs", c.SSH+":"+a.RemotePath("jogos"), dir,
		"-o", "ro,reconnect,ServerAliveInterval=15,ServerAliveCountMax=3",
		"-o", "cache=yes,kernel_cache,auto_cache,idmap=user"); err != nil {
		return "", fmt.Errorf("sshfs falhou: %v", err)
	}
	return fmt.Sprintf("🎮 jogos do servidor em %s/roms (só leitura)\n   ES-DE: aponte o diretório de ROMs pra %s/roms", dir, dir), nil
}

func cmdUmount(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "umount",
		Short:   "desmonta a pasta dos jogos",
		GroupID: "server",
		Args:    cobra.NoArgs,
		RunE:    func(*cobra.Command, []string) error { return a.Print(umount(a)) },
	}
}

func umount(a *app.App) (string, error) {
	dir := mountDir(a)
	if !app.IsDir(dir) || !sysinfo.IsMountPoint(dir) {
		return "não estava montado: " + dir, nil
	}
	if _, err := a.Exec.Output(nil, "fusermount3", "-u", dir); err != nil {
		if _, err := a.Exec.Output(nil, "fusermount", "-u", dir); err != nil {
			return "", fmt.Errorf("não desmontou %s: %v", dir, err)
		}
	}
	return "⏏️  desmontado: " + dir, nil
}
