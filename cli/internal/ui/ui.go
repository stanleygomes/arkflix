// Package ui desenha a saída da CLI com lipgloss: a paleta do app (terracota,
// musgo, areia), banner e barra com gradiente, painel com borda arredondada.
// Cor só em terminal e sem NO_COLOR (https://no-color.org); fora disso, texto
// puro (pipe, cron e o hook de saves leem sem lixo).
package ui

import (
	"image/color"
	"io"
	"os"
	"strings"
	"sync"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/colorprofile"
	"github.com/charmbracelet/x/term"
)

// Style liga ou desliga a cor (fora de terminal, tudo sai sem código ANSI).
type Style struct {
	On      bool
	profile colorprofile.Profile
	dark    bool
}

var (
	darkOnce sync.Once
	darkBg   = true
)

// isDark: o fundo do terminal é escuro? Pergunta uma vez só (e só em terminal).
func isDark() bool {
	darkOnce.Do(func() {
		if IsTerminal(os.Stdin) && IsTerminal(os.Stderr) {
			darkBg = lipgloss.HasDarkBackground(os.Stdin, os.Stderr)
		}
	})
	return darkBg
}

// New: cor se w é um terminal e o NO_COLOR não está ligado.
func New(w io.Writer) Style {
	if os.Getenv("NO_COLOR") != "" || os.Getenv("TERM") == "dumb" || !IsTerminal(w) {
		return Style{}
	}
	return Style{On: true, profile: colorprofile.Detect(w, os.Environ()), dark: isDark()}
}

// IsTerminal: o arquivo é um terminal (stdin, stdout ou stderr de verdade).
func IsTerminal(f any) bool {
	file, ok := f.(*os.File)
	// ModeCharDevice não basta: /dev/null (stdin de cron, systemd, ssh -n)
	// também é dispositivo de caractere, e o huh quebra nele.
	return ok && term.IsTerminal(file.Fd())
}

// Palette: as cores do app (web/src/styles/theme.css), claro e escuro.
type Palette struct {
	Accent, Moss, Sand, Danger, Soft, Line, Text color.Color
}

// Colors devolve a paleta do fundo atual.
func (s Style) Colors() Palette {
	ld := lipgloss.LightDark(s.dark)
	return Palette{
		Accent: ld(lipgloss.Color("#A94B24"), lipgloss.Color("#E08A64")),
		Moss:   ld(lipgloss.Color("#4D6638"), lipgloss.Color("#A3BB86")),
		Sand:   ld(lipgloss.Color("#7A4A12"), lipgloss.Color("#E9C185")),
		Danger: ld(lipgloss.Color("#A8281E"), lipgloss.Color("#F2877A")),
		Soft:   ld(lipgloss.Color("#5C5850"), lipgloss.Color("#A8A397")),
		Line:   ld(lipgloss.Color("#DCD9D0"), lipgloss.Color("#3A3832")),
		Text:   ld(lipgloss.Color("#1F1E1B"), lipgloss.Color("#EDEBE4")),
	}
}

// IsDark: o fundo é escuro (o tema do huh usa).
func (s Style) IsDark() bool { return s.dark }

func (s Style) paint(st lipgloss.Style, text string) string {
	if !s.On || text == "" {
		return text
	}
	return st.Render(text)
}

func (s Style) fg(c color.Color) lipgloss.Style {
	return lipgloss.NewStyle().Foreground(s.profile.Convert(c))
}

func (s Style) Bold(t string) string   { return s.paint(lipgloss.NewStyle().Bold(true), t) }
func (s Style) Dim(t string) string    { return s.paint(s.fg(s.Colors().Soft), t) }
func (s Style) Cyan(t string) string   { return s.paint(s.fg(s.Colors().Accent), t) }
func (s Style) Green(t string) string  { return s.paint(s.fg(s.Colors().Moss), t) }
func (s Style) Yellow(t string) string { return s.paint(s.fg(s.Colors().Sand), t) }
func (s Style) Red(t string) string    { return s.paint(s.fg(s.Colors().Danger), t) }
func (s Style) Title(t string) string  { return s.paint(s.fg(s.Colors().Accent).Bold(true), t) }

// Step: " 2/5 " em pílula + o título, no assistente e no `server up`.
func (s Style) Step(n, total int, text string) string {
	num := " " + itoa(n) + "/" + itoa(total) + " "
	if !s.On {
		return "[" + strings.TrimSpace(num) + "] " + text
	}
	c := s.Colors()
	pill := lipgloss.NewStyle().Bold(true).
		Foreground(s.profile.Convert(lipgloss.Color("#1C1B18"))).
		Background(s.profile.Convert(c.Accent)).Render(num)
	return pill + " " + s.Bold(text)
}

func itoa(n int) string {
	if n < 0 {
		return "-" + itoa(-n)
	}
	if n < 10 {
		return string(rune('0' + n))
	}
	return itoa(n/10) + string(rune('0'+n%10))
}

// gradient pinta cada linha (ou cada caractere) de uma cor entre from e to.
func (s Style) gradient(parts []string, from, to color.Color) []string {
	if !s.On || len(parts) == 0 {
		return parts
	}
	steps := lipgloss.Blend1D(max(len(parts), 2), from, to)
	out := make([]string, len(parts))
	for i, p := range parts {
		out[i] = s.fg(steps[i]).Render(p)
	}
	return out
}

// Banner: a arca do help, do terracota ao musgo. Fora de terminal, vazio.
func (s Style) Banner() string {
	if !s.On {
		return ""
	}
	c := s.Colors()
	art := s.gradient([]string{
		`        |\`,
		`        | \`,
		`        |  \`,
		`   _____|___\___`,
		`   \  o  o  o  /`,
		` ~~~\_________/~~~`,
	}, c.Accent, c.Moss)
	title := lipgloss.NewStyle().Bold(true).Render(strings.Join(s.gradient(strings.Split("a r k f l i x", ""), c.Accent, c.Sand), ""))
	art[1] = Pad(art[1], 16) + title
	art[2] = Pad(art[2], 16) + s.Dim("sua mídia preservada, a bordo e a salvo")
	return strings.Join(art, "\n") + "\n"
}

// Bar: barra de progresso com gradiente (pct de 0 a 100).
func (s Style) Bar(pct float64, width int) string {
	full := min(width, max(0, int(pct/100*float64(width))))
	if !s.On {
		return strings.Repeat("█", full) + strings.Repeat("░", width-full)
	}
	c := s.Colors()
	cells := s.gradient(strings.Split(strings.Repeat("█", width), ""), c.Accent, c.Moss)
	return strings.Join(cells[:full], "") + s.fg(c.Line).Render(strings.Repeat("━", width-full))
}

// Box: painel com borda arredondada, título na borda de cima e linhas
// "rótulo  valor" (rótulos alinhados).
func (s Style) Box(title string, rows [][2]string) string {
	label := 0
	for _, r := range rows {
		label = max(label, Width(r[0]))
	}
	lines := make([]string, len(rows))
	for i, r := range rows {
		lines[i] = s.Dim(Pad(r[0], label)) + "  " + r[1]
	}
	body := strings.Join(lines, "\n")
	inner := max(lipgloss.Width(body), Width(title)+2)
	if !s.On {
		var b strings.Builder
		b.WriteString("╭─ " + title + " " + strings.Repeat("─", max(0, inner-Width(title)-1)) + "╮\n")
		for _, l := range lines {
			b.WriteString("│ " + Pad(l, inner) + " │\n")
		}
		b.WriteString("╰" + strings.Repeat("─", inner+2) + "╯")
		return b.String()
	}
	c := s.Colors()
	box := lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(s.profile.Convert(c.Line)).
		Padding(0, 1).Width(inner + 4).
		Render(body)
	// título encaixado na borda de cima: ╭─ título ───╮
	all := strings.Split(box, "\n")
	line := s.fg(c.Line)
	all[0] = line.Render("╭─ ") + s.Title(title) + line.Render(" "+strings.Repeat("─", max(0, inner-Width(title)-1))+"╮")
	return strings.Join(all, "\n")
}
