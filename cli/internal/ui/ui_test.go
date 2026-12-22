package ui

import (
	"os"
	"strings"
	"testing"
)

func TestWidthAndBox(t *testing.T) {
	if Width("\033[1mação\033[0m") != 4 || Width("🎬 x") != 4 || Width("⚙️") != 2 {
		t.Errorf("Width: %d %d %d", Width("\033[1mação\033[0m"), Width("🎬 x"), Width("⚙️"))
	}
	box := Style{}.Box("t", [][2]string{{"🎬 filmes", "1"}, {"a", "dois"}})
	lines := strings.Split(box, "\n")
	for _, l := range lines[1:] {
		if Width(l) != Width(lines[0]) {
			t.Errorf("borda desalinhada:\n%s", box)
		}
	}
	if (Style{}).Banner() != "" || (Style{}).Bold("x") != "x" {
		t.Error("sem cor, sem ANSI")
	}
}

func TestDevNullIsNotATerminal(t *testing.T) {
	null, err := os.Open(os.DevNull)
	if err != nil {
		t.Skip(err)
	}
	defer null.Close()
	if IsTerminal(null) {
		t.Error("/dev/null (stdin de cron) não é terminal")
	}
}
