// Package media guarda as regras do vídeo do acervo e os utilitários de
// arquivo (nome, tamanho, pasta). Sem rede e sem processo: só regra.
//
// Formato do acervo: o que o Chromecast de 3ª geração toca direto. MP4 com
// faststart, H.264 8-bit (yuv420p) até High@4.1 e 1080p, AAC-LC estéreo.
// Fora disso a TV dá erro ou o servidor converte a cada play.
package media

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Layout do HD (origem) e do servidor (destino).
const (
	HDMovies    = "arkflix-movies-and-shows/Movies"
	HDShows     = "arkflix-movies-and-shows/Shows"
	HDMusic     = "arkflix-music"
	HDGames     = "arkflix-games"
	HDSaves     = "arkflix-saves"
	HDDownloads = "Downloads"
	ArchiveName = "archive.txt" // o que o yt-dlp já baixou (evita rebaixar)
)

var videoExts = map[string]bool{".mp4": true, ".mkv": true, ".avi": true, ".webm": true, ".mov": true}

var h264Profiles = map[string]bool{"Baseline": true, "Constrained Baseline": true, "Main": true, "High": true}

const (
	maxLevel  = 41
	MaxHeight = 1080
)

// Info: o que importa do ffprobe pra decidir se o Chromecast toca o arquivo.
type Info struct {
	Duration float64
	VCodec   string
	Profile  string
	Level    int
	PixFmt   string
	Height   int
	ACodec   string
	AProfile string
	Channels int
}

// ProbeArgs: o ffprobe que gera o JSON que Parse lê.
func ProbeArgs(file string) []string {
	return []string{"ffprobe", "-v", "error", "-show_entries",
		"format=duration:stream=codec_type,codec_name,profile,level,pix_fmt,height,channels",
		"-of", "json", file}
}

// Parse lê o JSON do ffprobe (vídeo e áudio: o primeiro stream de cada).
func Parse(data []byte) Info {
	var raw struct {
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
		Streams []struct {
			Type     string `json:"codec_type"`
			Codec    string `json:"codec_name"`
			Profile  string `json:"profile"`
			Level    int    `json:"level"`
			PixFmt   string `json:"pix_fmt"`
			Height   int    `json:"height"`
			Channels int    `json:"channels"`
		} `json:"streams"`
	}
	_ = json.Unmarshal(data, &raw)
	m := Info{VCodec: "desconhecido", ACodec: "desconhecido"}
	m.Duration, _ = strconv.ParseFloat(raw.Format.Duration, 64)
	video, audio := false, false
	for _, st := range raw.Streams {
		switch {
		case st.Type == "video" && !video:
			video = true
			m.VCodec, m.Profile, m.Level, m.PixFmt, m.Height = st.Codec, st.Profile, st.Level, st.PixFmt, st.Height
		case st.Type == "audio" && !audio:
			audio = true
			m.ACodec, m.AProfile, m.Channels = st.Codec, st.Profile, st.Channels
		}
	}
	return m
}

// VideoOK: H.264 8-bit até High@4.1 e 1080p, dá pra copiar sem recodificar.
func (m Info) VideoOK() bool {
	return m.VCodec == "h264" && h264Profiles[m.Profile] && m.Level > 0 && m.Level <= maxLevel &&
		m.PixFmt == "yuv420p" && m.Height > 0 && m.Height <= MaxHeight
}

// AudioOK: AAC-LC até 2 canais (5.1 faz o Chromecast desistir ao começar).
func (m Info) AudioOK() bool {
	return m.ACodec == "aac" && (m.AProfile == "LC" || m.AProfile == "") && m.Channels > 0 && m.Channels <= 2
}

// Compatible: .mp4 com vídeo e áudio no padrão (nada a fazer).
func (m Info) Compatible(name string) bool {
	return strings.EqualFold(filepath.Ext(name), ".mp4") && m.VideoOK() && m.AudioOK()
}

// VideoArgs: copia o que está no padrão; recodifica (e reduz pra 1080p) o resto.
func (m Info) VideoArgs() []string {
	if m.VideoOK() {
		return []string{"-c:v", "copy"}
	}
	var scale []string
	if m.Height > MaxHeight {
		scale = []string{"-vf", fmt.Sprintf("scale=-2:%d", MaxHeight)}
	}
	return append(scale, "-c:v", "libx264", "-crf", "22", "-preset", "fast",
		"-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1")
}

// AudioArgs: copia AAC estéreo; o resto vira AAC estéreo 192k.
func (m Info) AudioArgs() []string {
	if m.AudioOK() {
		return []string{"-c:a", "copy"}
	}
	return []string{"-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"}
}

// ConvertArgs: o ffmpeg completo de in pra out (sem o -progress, que quem roda põe).
func (m Info) ConvertArgs(in, out string) []string {
	args := append([]string{"-i", in}, m.VideoArgs()...)
	args = append(args, m.AudioArgs()...)
	return append(args, "-movflags", "+faststart", "-f", "mp4", "-y", out)
}

var (
	ytID       = regexp.MustCompile(`\s*\[[\w-]{11}\]\s*$`)
	channelTag = regexp.MustCompile(`\s+-\s+@\w+(\s*\(\d+\))?\s*$`)
	dubbed     = regexp.MustCompile(`(?i)[ ._-]*\bdublado\b[ ._-]*`)
	spaces     = regexp.MustCompile(`\s{2,}`)
	// "Nome ｜ Filme Infantil Completo em Português": depois da barra ou do
	// "Filme Completo" não é mais o nome (o servidor não achava a capa).
	titleSep  = regexp.MustCompile(`\s*[｜|]\s*`)
	fullMovie = regexp.MustCompile(`(?i)\s*[-–]?\s*\bfilme(?:\s+\pL+)?\s+completo\b.*$`)
)

// CleanName tira "Dublado", o [id] do yt-dlp, o "- @canal" e o que vem
// depois de "｜" ou de "Filme Completo" no nome.
func CleanName(stem string) string {
	stem = ytID.ReplaceAllString(stem, "")
	stem = channelTag.ReplaceAllString(stem, "")
	if m := titleSep.FindStringIndex(stem); m != nil && m[0] > 0 {
		stem = stem[:m[0]]
	}
	if m := fullMovie.FindStringIndex(stem); m != nil && m[0] > 0 {
		stem = stem[:m[0]]
	}
	stem = strings.ReplaceAll(stem, "：", " - ")
	stem = dubbed.ReplaceAllString(stem, " ")
	return strings.TrimSpace(spaces.ReplaceAllString(stem, " "))
}

// Stem: o nome do arquivo sem pasta e sem extensão.
func Stem(name string) string { return strings.TrimSuffix(filepath.Base(name), filepath.Ext(name)) }

// VideosIn: vídeos direto na pasta (sem descer), em ordem alfabética.
func VideosIn(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if e.Type().IsRegular() && videoExts[strings.ToLower(filepath.Ext(e.Name()))] {
			out = append(out, filepath.Join(dir, e.Name()))
		}
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i]) < strings.ToLower(out[j]) })
	return out
}

// HumanSize: 1536 -> "1.5 KB".
func HumanSize(size float64) string {
	for _, unit := range []string{"B", "KB", "MB", "GB"} {
		if size < 1024 {
			return fmt.Sprintf("%.1f %s", size, unit)
		}
		size /= 1024
	}
	return fmt.Sprintf("%.1f TB", size)
}

// FmtTime: 3725 -> "01:02:05".
func FmtTime(seconds float64) string {
	t := int(max(0, seconds))
	return fmt.Sprintf("%02d:%02d:%02d", t/3600, t/60%60, t%60)
}

// FileSize: tamanho em bytes (0 se não existe).
func FileSize(p string) int64 {
	info, err := os.Stat(p)
	if err != nil {
		return 0
	}
	return info.Size()
}

// IsURL: começa com http:// ou https://.
func IsURL(v string) bool { return strings.HasPrefix(v, "http://") || strings.HasPrefix(v, "https://") }
