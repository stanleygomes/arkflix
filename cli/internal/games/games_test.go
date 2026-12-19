package games

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
)

func TestConsoleOf(t *testing.T) {
	if c, _ := ConsoleOf([]string{"Mario.sfc", "leia.txt"}); c != "snes" {
		t.Errorf("snes: %q", c)
	}
	if _, why := ConsoleOf([]string{"a.gba", "b.nds"}); why == "" {
		t.Error("misturar consoles devia dar motivo")
	}
	if _, why := ConsoleOf([]string{"jogo.gdi"}); why == "" {
		t.Error("Dreamcast não roda no navegador")
	}
	if ByExt("X.Z64") != "n64" || ByExt("x.iso") != "" {
		t.Error("ByExt")
	}
	if !IsConsole("psp") || IsConsole("dreamcast") {
		t.Error("IsConsole")
	}
}

func TestParse7zList(t *testing.T) {
	out := "Path = pasta\nAttributes = D....\n\nPath = pasta/Jogo.cue\nAttributes = A\n\nPath = pasta/Jogo.bin\nSize = 3\n"
	got := Parse7zList(out)
	if len(got) != 2 || got[0] != "pasta/Jogo.cue" || !HasDisc(got) {
		t.Fatalf("Parse7zList = %v", got)
	}
}

func TestFixCue(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "Jogo.bin"), nil, 0o644)
	cue := filepath.Join(dir, "Jogo.cue")
	os.WriteFile(cue, []byte("FILE \"F:\\jogos\\JOGO.BIN\" BINARY\r\n  TRACK 01 MODE2/2352\n"), 0o644)
	changed, err := FixCue(cue)
	data, _ := os.ReadFile(cue)
	if err != nil || !changed || string(data) != "FILE \"Jogo.bin\" BINARY\n  TRACK 01 MODE2/2352\n" {
		t.Fatalf("FixCue = %v %v %q", changed, err, data)
	}
	if changed, _ := FixCue(cue); changed {
		t.Error("segunda vez não muda nada")
	}
}

func TestChdIsDVDAndPacked(t *testing.T) {
	dir := t.TempDir()
	head := make([]byte, 140)
	copy(head, "MComprHD")
	binary.BigEndian.PutUint32(head[12:16], 5)
	binary.BigEndian.PutUint64(head[48:56], 124)
	copy(head[124:], "DVD ")
	dvd := filepath.Join(dir, "a.chd")
	os.WriteFile(dvd, head, 0o644)
	if !ChdIsDVD(dvd) {
		t.Error("CHD com metadado DVD")
	}
	copy(head[124:], "CHT2")
	os.WriteFile(dvd, head, 0o644)
	if ChdIsDVD(dvd) {
		t.Error("CHD de CD não é DVD")
	}
	packed := filepath.Join(dir, "x.zip")
	os.WriteFile(packed, []byte("7z\xbc\xaf\x27\x1crest"), 0o644)
	if !IsPacked(packed) {
		t.Error("7z com extensão trocada")
	}
	if CleanCatalog("1571 - LEGO (USA).iso") != "LEGO (USA).iso" {
		t.Error("CleanCatalog")
	}
}
