package commands

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// withAPI: abre o cliente (e o túnel, se precisar), roda fn e fecha.
func withAPI(a *app.App, fn func(*api.Client) error) error {
	cl, stop, err := a.API()
	if err != nil {
		return err
	}
	defer stop()
	return fn(cl)
}

func decode(raw []byte, v any) error {
	if err := json.Unmarshal(raw, v); err != nil {
		return fmt.Errorf("resposta estranha do servidor: %w", err)
	}
	return nil
}

func pathEscape(s string) string { return url.PathEscape(s) }

// table: colunas alinhadas, cabeçalho apagado. Sem linhas: "(nada)".
func table(s ui.Style, head []string, rows [][]string) string {
	if len(rows) == 0 {
		return s.Dim("(nada)")
	}
	width := make([]int, len(head))
	for i, h := range head {
		width[i] = ui.Width(h)
	}
	for _, r := range rows {
		for i, c := range r {
			if i < len(width) {
				width[i] = max(width[i], ui.Width(c))
			}
		}
	}
	var b strings.Builder
	line := func(cells []string, paint func(string) string) {
		parts := make([]string, len(cells))
		for i, c := range cells {
			if i == len(cells)-1 {
				parts[i] = c
			} else {
				parts[i] = ui.Pad(c, width[i])
			}
		}
		b.WriteString(paint(strings.TrimRight(strings.Join(parts, "  "), " ")) + "\n")
	}
	line(head, s.Dim)
	for _, r := range rows {
		line(r, func(t string) string { return t })
	}
	return strings.TrimRight(b.String(), "\n")
}

func parseTime(p *string) time.Time {
	if p == nil {
		return time.Time{}
	}
	t, _ := time.Parse(time.RFC3339, *p)
	return t
}

// day: a data (2026-12-19) ou "—".
func day(p *string) string {
	t := parseTime(p)
	if t.IsZero() {
		return "—"
	}
	return t.Local().Format("2006-01-02")
}

// ago: "agora", "5 min", "3 h", "2 d" ou "nunca".
func ago(p *string) string {
	t := parseTime(p)
	if t.IsZero() {
		return "nunca"
	}
	d := time.Since(t)
	switch {
	case d < time.Minute:
		return "agora"
	case d < time.Hour:
		return fmt.Sprintf("%d min", int(d.Minutes()))
	case d < 48*time.Hour:
		return fmt.Sprintf("%d h", int(d.Hours()))
	}
	return fmt.Sprintf("%d d", int(d.Hours()/24))
}

// bytesHuman: 1.2 GB.
func bytesHuman(n float64) string {
	units := []string{"B", "KB", "MB", "GB", "TB"}
	i := 0
	for n >= 1024 && i < len(units)-1 {
		n /= 1024
		i++
	}
	if i == 0 {
		return fmt.Sprintf("%.0f B", n)
	}
	return fmt.Sprintf("%.1f %s", n, units[i])
}
