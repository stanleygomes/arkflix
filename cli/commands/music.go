package commands

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/lyrics"
	"github.com/stanleygomes/arkflix/cli/internal/media"
	"github.com/stanleygomes/arkflix/cli/internal/run"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

const (
	// mesmo padrão do spotDL: <playlist>/Artista - Música.mp3
	musicName    = "%(artists.0,artist,creator,uploader)s - %(track,title)s.%(ext)s"
	musicSingles = "Avulsas"
)

func remoteMusic(a *app.App) string { return a.RemotePath("musicas") }

// localMusicDir: rodando no próprio servidor (ssh: local), a pasta de música é
// local. Com um servidor remoto, nunca: a mesma pasta pode existir aqui.
func localMusicDir(a *app.App) string {
	if !a.IsLocal() {
		return ""
	}
	dir := remoteMusic(a)
	if info, err := os.Stat(dir); err == nil && info.IsDir() && writable(dir) {
		return dir
	}
	return ""
}

func writable(dir string) bool {
	f, err := os.CreateTemp(dir, ".arkflix-w-")
	if err != nil {
		return false
	}
	f.Close()
	os.Remove(f.Name())
	return true
}

func splitLines(s string) []string {
	var out []string
	for _, l := range strings.Split(s, "\n") {
		if l = strings.TrimRight(l, "\r"); l != "" {
			out = append(out, l)
		}
	}
	return out
}

func remoteArchive(a *app.App) ([]string, error) {
	if dir := localMusicDir(a); dir != "" {
		data, _ := os.ReadFile(filepath.Join(dir, media.ArchiveName))
		return splitLines(string(data)), nil
	}
	out, err := a.SSH("cat "+run.Quote(remoteMusic(a)+"/"+media.ArchiveName)+" 2>/dev/null || true", "")
	return splitLines(out), err
}

func appendRemoteArchive(a *app.App, lines []string) error {
	if len(lines) == 0 {
		return nil
	}
	text := strings.Join(lines, "\n") + "\n"
	if dir := localMusicDir(a); dir != "" {
		f, err := os.OpenFile(filepath.Join(dir, media.ArchiveName), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
		if err != nil {
			return err
		}
		defer f.Close()
		_, err = f.WriteString(text)
		return err
	}
	_, err := a.SSH(a.Sudo()+"tee -a "+run.Quote(remoteMusic(a)+"/"+media.ArchiveName)+" >/dev/null", text)
	return err
}

// mergeArchive: archive.txt fica fora do rsync; os dois lados ganham a união.
func mergeArchive(a *app.App, local string, dry bool) error {
	remote, err := remoteArchive(a)
	if err != nil {
		return err
	}
	data, _ := os.ReadFile(local)
	mine := splitLines(string(data))
	missingLocal, missingRemote := diffLines(remote, mine), diffLines(mine, remote)
	a.Logf("🗂  archive: +%d no HD, +%d no servidor", len(missingLocal), len(missingRemote))
	if dry {
		return nil
	}
	if len(missingLocal) > 0 {
		if err := os.WriteFile(local, []byte(strings.Join(append(mine, missingLocal...), "\n")+"\n"), 0o644); err != nil {
			return err
		}
	}
	return appendRemoteArchive(a, missingRemote)
}

// diffLines: o que tem em from e falta em to (na ordem de from).
func diffLines(from, to []string) []string {
	seen := make(map[string]bool, len(to))
	for _, l := range to {
		seen[l] = true
	}
	var out []string
	for _, l := range from {
		if !seen[l] {
			out = append(out, l)
		}
	}
	return out
}

func trackOf(a *app.App, file string) lyrics.Track {
	out, _ := a.Exec.Output(nil, "ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", file)
	return lyrics.ParseTags([]byte(out), media.Stem(file))
}

// lyricsFor grava o .lrc ao lado das músicas sem letra; devolve quantas achou.
func lyricsFor(a *app.App, files []string) int {
	client := lyrics.New(a.Version)
	found := 0
	for _, f := range files {
		if !lyrics.AudioExts[strings.ToLower(filepath.Ext(f))] || app.Exists(lyrics.LrcPath(f)) {
			continue
		}
		if text := client.Find(trackOf(a, f)); text != "" {
			if os.WriteFile(lyrics.LrcPath(f), []byte(strings.TrimSpace(text)+"\n"), 0o644) == nil {
				found++
				a.Logf("📝 letra: %s", filepath.Base(f))
			}
		}
	}
	return found
}

func audioFiles(root string) []string {
	var out []string
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() && lyrics.AudioExts[strings.ToLower(filepath.Ext(p))] {
			out = append(out, p)
		}
		return nil
	})
	sort.Strings(out)
	return out
}

func cmdMusic(a *app.App) *cobra.Command {
	var browser string
	var dry bool
	cmd := &cobra.Command{
		Use:     "music <url>",
		Short:   "YouTube ou Spotify → músicas do servidor, com letra",
		GroupID: "send",
		Long: "Baixa numa pasta temporária e manda direto pra musicas/ no servidor\n" +
			"(Avulsas/ ou <playlist>/, \"Artista - Música.mp3\"), com a letra (.lrc) do\n" +
			"LRCLIB. watch?v=...&list=... baixa só a faixa.\n\n" + writesProd,
		Example: `arkflix music https://music.youtube.com/watch?v=xxxx
arkflix music https://youtube.com/playlist?list=xxxx --dry-run
arkflix music https://open.spotify.com/album/xxxx`,
		Args: cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error { return a.Print(sendMusic(a, args[0], browser, dry)) },
	}
	cmd.Flags().StringVar(&browser, "browser", "none", "usa os cookies do navegador (chrome, firefox)")
	cmd.Flags().BoolVar(&dry, "dry-run", false, "baixa, mas não envia")
	return cmd
}

func sendMusic(a *app.App, link, browser string, dry bool) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	local := localMusicDir(a)
	bins := []string{"rsync", "ssh"}
	if local != "" {
		bins = []string{"rsync"}
	}
	if err := a.RequireBins(bins...); err != nil {
		return "", err
	}
	work, err := os.MkdirTemp("", "arkflix-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(work)
	before, err := remoteArchive(a)
	if err != nil {
		return "", err
	}
	if len(before) > 0 {
		_ = os.WriteFile(filepath.Join(work, media.ArchiveName), []byte(strings.Join(before, "\n")+"\n"), 0o644)
	}
	var code int
	if strings.Contains(link, "spotify.com") {
		code, err = a.Spotdl(link, work)
	} else {
		single := !strings.Contains(link, "playlist?list=")
		folder := "%(playlist_title,playlist)s"
		if single {
			folder = musicSingles
		}
		code, err = a.YtDlp(link, "mp3", work, browser, single, folder+"/"+musicName)
	}
	if err != nil {
		return "", err
	}
	songs := audioFiles(work)
	if len(songs) == 0 {
		if code == 0 {
			return "🎵 nada novo (já está no servidor)", nil
		}
		return "", fmt.Errorf("download falhou (exit %d), nada pra enviar", code)
	}
	letters := lyricsFor(a, songs)
	target := a.Remote(remoteMusic(a) + "/")
	if local != "" {
		target = local + "/"
	}
	rc, err := a.Rsync(work+"/", target, dry, "--exclude="+media.ArchiveName)
	if err != nil {
		return "", err
	}
	if rc != 0 {
		return "", errors.New("envio pro servidor falhou")
	}
	if !dry {
		after, _ := os.ReadFile(filepath.Join(work, media.ArchiveName))
		if err := appendRemoteArchive(a, diffLines(splitLines(string(after)), before)); err != nil {
			return "", err
		}
		if local == "" {
			a.ServerScan()
		}
	}
	names := make([]string, len(songs))
	for i, s := range songs {
		names[i], _ = filepath.Rel(work, s)
	}
	summary := fmt.Sprintf("🎵 %d no servidor (%d letras)%s: %s", len(songs), letters, app.DryTag(dry), strings.Join(names, ", "))
	if code != 0 {
		return "", app.PartialError{Msg: fmt.Sprintf("%s (alguns itens falharam, exit %d)", summary, code)}
	}
	return summary, nil
}

// remoteMissingLyrics: 1 SSH lista as músicas sem .lrc no servidor e lê as
// tags com o ffprobe de lá (precisa de python3 e ffprobe no servidor).
const remoteLyricsScript = `import json, subprocess, sys
from pathlib import Path
root = Path(sys.argv[1])
exts = {".mp3", ".m4a", ".opus", ".flac", ".ogg"}
for p in sorted(root.rglob("*")):
  if p.is_file() and p.suffix.lower() in exts and not p.with_suffix(".lrc").is_file():
    r = subprocess.run(["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", str(p)], capture_output=True, text=True)
    print(json.dumps({"rel": str(p.relative_to(root)), "data": json.loads(r.stdout or "{}")}))
`

type remoteSong struct {
	rel string
	lyrics.Track
}

func remoteMissingLyrics(a *app.App) ([]remoteSong, error) {
	out, err := a.SSH("python3 - "+run.Quote(remoteMusic(a)), remoteLyricsScript)
	if err != nil {
		return nil, err
	}
	var songs []remoteSong
	for _, line := range splitLines(out) {
		var row struct {
			Rel  string          `json:"rel"`
			Data json.RawMessage `json:"data"`
		}
		if json.Unmarshal([]byte(line), &row) == nil {
			songs = append(songs, remoteSong{row.Rel, lyrics.ParseTags(row.Data, media.Stem(row.Rel))})
		}
	}
	return songs, nil
}

func cmdLyrics(a *app.App) *cobra.Command {
	var dry bool
	cmd := &cobra.Command{
		Use:     "lyrics",
		Short:   "busca letras (.lrc) pras músicas do servidor que não têm",
		GroupID: "send",
		Long:    "Procura no LRCLIB (sincronizada primeiro) e manda o .lrc pra pasta da música.\n\n" + writesProd,
		Example: `arkflix lyrics --dry-run               # só conta quantas acharia
arkflix lyrics`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error { return a.Print(fetchLyrics(a, dry)) },
	}
	cmd.Flags().BoolVar(&dry, "dry-run", false, "busca, mas não envia")
	return cmd
}

func fetchLyrics(a *app.App, dry bool) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	if local := localMusicDir(a); local != "" {
		var pending []string
		for _, f := range audioFiles(local) {
			if !app.Exists(lyrics.LrcPath(f)) {
				pending = append(pending, f)
			}
		}
		if len(pending) == 0 {
			return "📝 todas as músicas já têm letra", nil
		}
		found := 0
		if dry {
			client := lyrics.New(a.Version)
			for _, f := range pending {
				if client.Find(trackOf(a, f)) != "" {
					found++
				}
			}
		} else {
			found = lyricsFor(a, pending)
		}
		return fmt.Sprintf("📝 %d/%d letras%s", found, len(pending), app.DryTag(dry)), nil
	}
	if err := a.RequireBins("rsync", "ssh"); err != nil {
		return "", err
	}
	s := ui.New(a.Stderr)
	sp := s.Spin(a.Stderr, "procurando músicas sem letra no servidor")
	missing, err := remoteMissingLyrics(a)
	sp.End(err == nil, fmt.Sprintf("%d músicas sem letra", len(missing)))
	if err != nil {
		return "", err
	}
	if len(missing) == 0 {
		return "📝 todas as músicas do servidor já têm letra", nil
	}
	work, err := os.MkdirTemp("", "arkflix-lyrics-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(work)
	client := lyrics.New(a.Version)
	found := 0
	for i, song := range missing {
		text := client.Find(song.Track)
		if text == "" {
			continue
		}
		dest := filepath.Join(work, lyrics.LrcPath(song.rel))
		if os.MkdirAll(filepath.Dir(dest), 0o755) != nil || os.WriteFile(dest, []byte(strings.TrimSpace(text)+"\n"), 0o644) != nil {
			continue
		}
		found++
		a.Logf("📝 %s %s", s.Dim(fmt.Sprintf("[%d/%d]", i+1, len(missing))), song.rel)
	}
	if found > 0 {
		rc, err := a.Rsync(work+"/", a.Remote(remoteMusic(a)+"/"), dry)
		if err != nil {
			return "", err
		}
		if rc != 0 {
			return "", errors.New("envio das letras pro servidor falhou")
		}
		if !dry {
			a.ServerScan()
		}
	}
	return fmt.Sprintf("📝 %d/%d letras%s", found, len(missing), app.DryTag(dry)), nil
}
