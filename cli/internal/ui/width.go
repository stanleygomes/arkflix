package ui

import (
	"strings"

	"charm.land/lipgloss/v2"
)

// Pad completa com espaços pela largura na tela (acento e emoji não quebram a coluna).
func Pad(text string, width int) string {
	if n := Width(text); n < width {
		return text + strings.Repeat(" ", width-n)
	}
	return text
}

// Width: colunas que o texto ocupa no terminal, sem os códigos de cor.
func Width(text string) int { return lipgloss.Width(text) }
