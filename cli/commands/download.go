package commands

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/media"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// localDownloads: destino sem HD, $XDG_DOWNLOAD_DIR (ou ~/Downloads)/arkflix.
func localDownloads() string {
	base := os.Getenv("XDG_DOWNLOAD_DIR")
	if base == "" {
		base = "~/Downloads"
	}
	return filepath.Join(config.ExpandHome(os.ExpandEnv(base)), "arkflix")
}

// downloadDest: com HD, relativo ao HD; sem HD, --dest absoluto vale e o
// resto vai pra pasta local (com aviso).
func downloadDest(a *app.App, destArg, def string) (string, string) {
	if a.HDMounted() {
		return resolveDir(a.Config().MediaRoot, destArg, def), ""
	}
	if destArg != "" && filepath.IsAbs(config.ExpandHome(destArg)) {
		return config.ExpandHome(destArg), ""
	}
	dest := filepath.Join(localDownloads(), destArg)
	return dest, fmt.Sprintf("⚠ HD não montado: salvo localmente em %s", dest)
}

func cmdDownload(a *app.App) *cobra.Command {
	var format, dest, browser string
	cmd := &cobra.Command{
		Use:     "download <url>",
		Short:   "baixa do YouTube (e o que o yt-dlp abrir) ou do Spotify",
		GroupID: "send",
		Long: "Vai pro HD (Downloads/ ou a pasta de música), ou pra ~/Downloads/arkflix\n" +
			"sem HD. Vídeo baixado já passa pelo optimize. Playlist vira subpasta.",
		Example: `arkflix download https://youtu.be/xxxx              # vídeo mp4
arkflix download https://youtu.be/xxxx --format mp3
arkflix download https://open.spotify.com/playlist/xxxx
arkflix download URL --browser chrome            # vídeo que pede login`,
		Args: cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			if format != "mp4" && format != "mp3" {
				return app.UsageError{Msg: "--format aceita mp4 ou mp3"}
			}
			return a.Print(download(a, args[0], format, dest, browser))
		},
	}
	cmd.Flags().StringVar(&format, "format", "mp4", "mp4 (vídeo) ou mp3 (áudio)")
	cmd.Flags().StringVar(&dest, "dest", "", "pasta de destino (relativo = ao HD)")
	cmd.Flags().StringVar(&browser, "browser", "none", "usa os cookies do navegador (chrome, firefox)")
	return cmd
}

func download(a *app.App, url, format, destArg, browser string) (string, error) {
	if strings.Contains(url, "spotify.com") {
		dest, warn := downloadDest(a, destArg, media.HDMusic)
		code, err := a.Spotdl(url, dest)
		if err != nil {
			return "", err
		}
		summary := app.JoinNonEmpty(" | ", "🎵 spotify → "+dest, warn)
		if code != 0 {
			return "", fmt.Errorf("spotdl terminou com exit %d (alguns itens falharam). %s", code, summary)
		}
		return summary, nil
	}
	def := media.HDDownloads
	if format == "mp3" {
		def = media.HDMusic
	}
	dest, warn := downloadDest(a, destArg, def)
	code, err := a.YtDlp(url, format, dest, browser, false, "")
	if err != nil {
		return "", err
	}
	summary := app.JoinNonEmpty(" | ", fmt.Sprintf("⬇️  %s → %s", format, dest), warn)
	if format == "mp4" {
		a.Logf("🔍 conferindo se o Chromecast toca (H.264 + AAC) em %s", dest)
		st, err := a.Convert(dest, filepath.Join(dest, "optimized"), true, false)
		if err != nil {
			return "", err
		}
		summary += fmt.Sprintf(" | otimizados: %d, já ok: %d", st.Converted, st.Compatible)
	}
	if code != 0 {
		return "", fmt.Errorf("yt-dlp terminou com exit %d (alguns itens falharam). %s", code, summary)
	}
	return summary, nil
}

func cmdMovie(a *app.App) *cobra.Command {
	var keep, dry bool
	var browser string
	cmd := &cobra.Command{
		Use:     "movie <arquivo|url>...",
		Short:   "converte e manda direto pros filmes do servidor (sem HD)",
		GroupID: "send",
		Long: "URL baixa antes. Converte numa pasta temporária, limpa o nome\n" +
			"(Dublado, [id], - @canal) e envia pra Movies/ no servidor. O original fica.\n\n" + writesProd,
		Example: `arkflix movie Filme.mkv --dry-run
arkflix movie https://youtu.be/xxxx`,
		Args: cobra.MinimumNArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			return a.Print(sendMovie(a, args, !keep, dry, browser))
		},
	}
	cmd.Flags().BoolVar(&keep, "keep-names", false, "não limpa o nome")
	cmd.Flags().BoolVar(&dry, "dry-run", false, "converte, mas não envia")
	cmd.Flags().StringVar(&browser, "browser", "none", "usa os cookies do navegador (chrome, firefox)")
	return cmd
}

func sendMovie(a *app.App, items []string, rename, dry bool, browser string) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	if err := a.RequireBins("ffmpeg", "ffprobe", "rsync", "ssh"); err != nil {
		return "", err
	}
	var files, urls, missing []string
	for _, item := range items {
		if media.IsURL(item) {
			urls = append(urls, item)
			continue
		}
		abs, _ := filepath.Abs(config.ExpandHome(item))
		if info, err := os.Stat(abs); err != nil || info.IsDir() {
			missing = append(missing, item)
		}
		files = append(files, abs)
	}
	if len(missing) > 0 {
		return "", fmt.Errorf("arquivo não existe: %s", strings.Join(missing, ", "))
	}
	work, err := os.MkdirTemp("", "arkflix-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(work)
	if len(urls) > 0 {
		downloaded := filepath.Join(work, "baixados")
		for _, url := range urls {
			code, err := a.YtDlp(url, "mp4", downloaded, browser, true, "")
			if err != nil {
				return "", err
			}
			if code != 0 {
				return "", fmt.Errorf("yt-dlp falhou: %s", url)
			}
		}
		files = append(files, media.VideosIn(downloaded)...)
	}
	out := filepath.Join(work, "prontos")
	if err := os.MkdirAll(out, 0o755); err != nil {
		return "", err
	}
	s := ui.New(a.Stderr)
	for i, file := range files {
		name := media.Stem(file)
		if rename {
			name = media.CleanName(name)
		}
		target := filepath.Join(out, name+".mp4")
		a.Logf("%s %s → %s", s.Cyan(fmt.Sprintf("▶ [%d/%d]", i+1, len(files))), filepath.Base(file), filepath.Base(target))
		if !a.ConvertFile(file, target, a.Probe(file)) {
			return "", fmt.Errorf("falha ao converter %s", filepath.Base(file))
		}
	}
	names := listNames(out)
	code, err := a.Rsync(out+"/", a.Remote(a.RemotePath("Movies")+"/"), dry)
	if err != nil {
		return "", err
	}
	if code != 0 {
		return "", errors.New("envio pro servidor falhou")
	}
	if !dry {
		a.ServerScan()
	}
	return fmt.Sprintf("🎬 %d nos filmes do servidor%s: %s", len(names), app.DryTag(dry), strings.Join(names, ", ")), nil
}

func listNames(dir string) []string {
	entries, _ := os.ReadDir(dir)
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	return names
}
