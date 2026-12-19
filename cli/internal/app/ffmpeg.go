package app

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/cli/internal/media"
)

// Probe: o ffprobe do arquivo, já lido.
func (a *App) Probe(file string) media.Info {
	out, _ := a.Exec.Output(nil, media.ProbeArgs(file)...)
	return media.Parse([]byte(out))
}

// ffmpeg com barra de progresso no terminal (fora dele, só o resultado).
func (a *App) ffmpeg(args []string, duration float64) bool {
	full := append([]string{"-nostdin", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1"}, args...)
	cmd := exec.Command("ffmpeg", full...)
	cmd.Stderr = a.Stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil || cmd.Start() != nil {
		return false
	}
	s := a.Err()
	started, last := time.Now(), time.Time{}
	scan := bufio.NewScanner(stdout)
	for scan.Scan() {
		line := scan.Text()
		if !s.On || !strings.HasPrefix(line, "out_time_us=") || time.Since(last) < 300*time.Millisecond {
			continue
		}
		us, err := strconv.ParseFloat(strings.TrimPrefix(line, "out_time_us="), 64)
		if err != nil {
			continue
		}
		last = time.Now()
		current := us / 1e6
		speed := current / max(time.Since(started).Seconds(), 0.001)
		if duration > 0 {
			pct := min(100, current/duration*100)
			eta := 0.0
			if speed > 0 {
				eta = (duration - current) / speed
			}
			fmt.Fprintf(a.Stderr, "\r   %s %5.1f%%  %s / %s  %s  ETA %s  ", s.Bar(pct, 28), pct,
				media.FmtTime(current), media.FmtTime(duration), s.Dim(fmt.Sprintf("%.1fx", speed)), media.FmtTime(eta))
		} else {
			fmt.Fprintf(a.Stderr, "\r   ⏳ %s...  ", media.FmtTime(current))
		}
	}
	err = cmd.Wait()
	if s.On {
		fmt.Fprint(a.Stderr, "\r\033[K")
	}
	return err == nil
}

// ConvertFile deixa no formato do acervo (copia o que está no padrão,
// recodifica o resto). Escreve num .part e troca no fim.
func (a *App) ConvertFile(file, output string, m media.Info) bool {
	temp := strings.TrimSuffix(output, filepath.Ext(output)) + ".part.mp4"
	if !a.ffmpeg(m.ConvertArgs(file, temp), m.Duration) {
		os.Remove(temp)
		return false
	}
	return os.Rename(temp, output) == nil
}

// ConvertStats: o placar de uma pasta convertida.
type ConvertStats struct{ Total, Converted, Skipped, Compatible, Failed int }

func (st ConvertStats) String() string {
	return fmt.Sprintf("%d vídeos: %d convertidos, %d já no formato, %d já existiam, %d falharam",
		st.Total, st.Converted, st.Compatible, st.Skipped, st.Failed)
}

// Convert passa os vídeos soltos de src pra dest no formato do acervo.
// skipCompatible: não copia o que já está no formato. rename: limpa o nome.
func (a *App) Convert(src, dest string, skipCompatible, rename bool) (ConvertStats, error) {
	if err := a.RequireBins("ffmpeg", "ffprobe"); err != nil {
		return ConvertStats{}, err
	}
	s := a.Err()
	files := media.VideosIn(src)
	st := ConvertStats{Total: len(files)}
	if len(files) == 0 {
		a.Logf("%s nenhum vídeo em %s", s.Yellow("⚠"), src)
		return st, nil
	}
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return st, err
	}
	a.Logf("🎬 %s vídeos em %s → %s", s.Bold(strconv.Itoa(len(files))), src, dest)
	for i, file := range files {
		name := media.Stem(file)
		if rename {
			name = media.CleanName(name)
		}
		output := filepath.Join(dest, name+".mp4")
		a.Logf("%s %s", s.Cyan(fmt.Sprintf("▶ [%d/%d]", i+1, len(files))), filepath.Base(file))
		if Exists(output) {
			a.Logf("   %s já existe: %s", s.Dim("⏭"), filepath.Base(output))
			st.Skipped++
			continue
		}
		m := a.Probe(file)
		if skipCompatible && m.Compatible(file) {
			a.Logf("   %s já está no formato do acervo", s.Green("✔"))
			st.Compatible++
			continue
		}
		a.Logf("   🎞  vídeo %s %s · 🔊 áudio %s %dch %s", m.VCodec, copyOr(s.Dim, s.Yellow, m.VideoOK(), "→ h264 8-bit"),
			m.ACodec, m.Channels, copyOr(s.Dim, s.Yellow, m.AudioOK(), "→ aac estéreo"))
		if a.ConvertFile(file, output, m) {
			a.Logf("   💾 %s (%s → %s)", filepath.Base(output),
				media.HumanSize(float64(media.FileSize(file))), media.HumanSize(float64(media.FileSize(output))))
			st.Converted++
		} else {
			a.Logf("   %s falhou: %s", s.Red("✘"), filepath.Base(file))
			st.Failed++
		}
	}
	return st, nil
}

func copyOr(dim, warn func(string) string, ok bool, change string) string {
	if ok {
		return dim("(cópia)")
	}
	return warn(change)
}
