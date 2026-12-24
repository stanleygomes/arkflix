package app

import (
	"os"
	"path/filepath"
	"strings"
)

// Spotdl baixa do Spotify (faixa solta ou playlist/álbum em subpasta).
func (a *App) Spotdl(url, dest string) (int, error) {
	if err := a.RequireBins("spotdl"); err != nil {
		return 0, err
	}
	pattern := "{artist} - {title}.{output-ext}"
	if !strings.Contains(url, "/track/") {
		pattern = "{list-name}/" + pattern
	}
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return 0, err
	}
	a.Logf("🎵 spotDL: %s → %s", url, dest)
	return a.Exec.Run("spotdl", "download", url, "--output", filepath.Join(dest, pattern),
		"--audio", "youtube-music", "youtube", "soundcloud", "--scan-for-songs",
		"--overwrite", "skip", "--print-errors")
}

// YtDlp baixa vídeo (mp4) ou áudio (mp3). single ignora o &list= da URL
// (rádio do YouTube Music baixaria tudo). template vazio = o padrão
// (playlist vira subpasta).
func (a *App) YtDlp(url, format, dest, browser string, single bool, template string) (int, error) {
	if err := a.RequireBins("yt-dlp"); err != nil {
		return 0, err
	}
	playlist := false
	if !single {
		out, _ := a.Exec.Output(nil, "yt-dlp", "--print", "playlist_title", "--playlist-items", "1", "--no-warnings", url)
		title := strings.TrimSpace(strings.SplitN(out, "\n", 2)[0])
		playlist = strings.Contains(url, "playlist?list=") || strings.Contains(url, "&list=") || (title != "" && title != "NA")
	}
	if template == "" {
		template = "%(title)s.%(ext)s"
		if playlist {
			template = "%(playlist_title,playlist)s/%(playlist_index)s - %(title)s.%(ext)s"
		}
	}
	kind := "item"
	if playlist {
		kind = "playlist"
	}
	a.Logf("⬇️  yt-dlp (%s, %s): %s → %s", format, kind, url, dest)
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return 0, err
	}
	args := []string{"yt-dlp"}
	if format == "mp3" {
		args = append(args, "-x", "--audio-format", "mp3", "--audio-quality", "0",
			"--ppa", `ThumbnailsConvertor+ffmpeg_o:-vf 'crop=min(iw\,ih):min(iw\,ih)'`)
	} else {
		args = append(args, "-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b", "--merge-output-format", "mp4")
	}
	args = append(args, "--js-runtimes", "node", "--remote-components", "ejs:github")
	if browser != "" && browser != "none" && browser != "false" {
		args = append(args, "--cookies-from-browser", browser)
	}
	if single {
		args = append(args, "--no-playlist")
	}
	args = append(args, "--download-archive", filepath.Join(dest, "archive.txt"), "--no-update",
		"--ignore-errors", "--progress", "--console-title", "--embed-thumbnail", "--embed-metadata",
		"-o", filepath.Join(dest, template), url)
	return a.Exec.Run(args...)
}
