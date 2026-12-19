package ui

import (
	"os"

	"charm.land/huh/v2"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/term"
)

// Theme: o tema dos formulários (huh) com a paleta do app.
func (s Style) Theme() huh.Theme {
	return huh.ThemeFunc(func(isDark bool) *huh.Styles {
		t := huh.ThemeBase(isDark)
		c := Style{On: true, profile: s.profile, dark: isDark}.Colors()
		conv := s.profile.Convert
		accent, moss, sand, danger, soft := conv(c.Accent), conv(c.Moss), conv(c.Sand), conv(c.Danger), conv(c.Soft)
		ink := conv(lipgloss.Color("#1C1B18"))

		f := &t.Focused
		f.Base = f.Base.BorderForeground(accent)
		f.Card = f.Base
		f.Title = f.Title.Foreground(accent).Bold(true)
		f.NoteTitle = f.NoteTitle.Foreground(accent).Bold(true).MarginBottom(1)
		f.Description = f.Description.Foreground(soft)
		f.ErrorIndicator = f.ErrorIndicator.Foreground(danger)
		f.ErrorMessage = f.ErrorMessage.Foreground(danger)
		f.SelectSelector = f.SelectSelector.Foreground(accent)
		f.NextIndicator = f.NextIndicator.Foreground(accent)
		f.PrevIndicator = f.PrevIndicator.Foreground(accent)
		f.SelectedOption = f.SelectedOption.Foreground(moss)
		f.SelectedPrefix = lipgloss.NewStyle().Foreground(moss).SetString("✓ ")
		f.UnselectedPrefix = lipgloss.NewStyle().Foreground(soft).SetString("• ")
		f.FocusedButton = f.FocusedButton.Foreground(ink).Background(accent).Bold(true)
		f.Next = f.FocusedButton
		f.BlurredButton = f.BlurredButton.Foreground(soft).Background(conv(c.Line))
		f.TextInput.Cursor = f.TextInput.Cursor.Foreground(sand)
		f.TextInput.Placeholder = f.TextInput.Placeholder.Foreground(soft)
		f.TextInput.Prompt = f.TextInput.Prompt.Foreground(accent)

		t.Blurred = t.Focused
		t.Blurred.Base = t.Focused.Base.BorderStyle(lipgloss.HiddenBorder())
		t.Blurred.Card = t.Blurred.Base
		t.Blurred.Title = t.Blurred.Title.Foreground(soft).Bold(false)
		t.Blurred.NextIndicator = lipgloss.NewStyle()
		t.Blurred.PrevIndicator = lipgloss.NewStyle()

		t.Group.Title = f.Title
		t.Group.Description = f.Description
		return t
	})
}

// FormWidth: a largura dos formulários (40 a 100 colunas; 80 se o terminal
// não diz o tamanho, que com 0 o campo de texto do huh quebra).
func FormWidth(f any) int {
	w := 0
	if file, ok := f.(*os.File); ok {
		w, _, _ = term.GetSize(file.Fd())
	}
	if w <= 0 {
		return 80
	}
	return min(max(w, 40), 100)
}
