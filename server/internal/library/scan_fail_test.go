package library_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/config"
	"github.com/stanleygomes/arkflix/server/internal/library"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

func touch(t *testing.T, parts ...string) {
	t.Helper()
	p := filepath.Join(parts...)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func kinds(t *testing.T, st *store.Store) map[string]int {
	t.Helper()
	out := map[string]int{}
	for _, it := range all(t, st) {
		out[it.Kind]++
	}
	return out
}

func rescan(t *testing.T, lib *library.Library) {
	t.Helper()
	if err := lib.Scan(context.Background()); err != nil {
		t.Fatal(err)
	}
}

// Subpasta que não deu pra ler (permissão, erro passageiro) não é "sumiu":
// os itens dela ficam, inclusive o álbum e o artista das faixas.
func TestScanKeepsUnreadableFolder(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root lê qualquer pasta")
	}
	movies, music := t.TempDir(), t.TempDir()
	touch(t, movies, "A (2000)", "A (2000).mkv")
	touch(t, movies, "B (2001)", "B (2001).mkv")
	touch(t, music, "Banda", "Disco", "Banda - Um.mp3")
	touch(t, music, "Outra", "Lp", "Outra - Dois.mp3")
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	lib := library.New(&config.Config{Movies: movies, Music: music, Data: t.TempDir()}, st)
	rescan(t, lib)
	before := kinds(t, st)
	if before[store.KindMovie] != 2 || before[store.KindTrack] != 2 || before[store.KindAlbum] != 2 {
		t.Fatalf("1º scan: %v", before)
	}
	for _, d := range []string{filepath.Join(movies, "B (2001)"), filepath.Join(music, "Outra")} {
		if err := os.Chmod(d, 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { os.Chmod(d, 0o755) })
	}
	rescan(t, lib)
	if got := kinds(t, st); got[store.KindMovie] != 2 || got[store.KindTrack] != 2 || got[store.KindAlbum] != 2 || got[store.KindArtist] != before[store.KindArtist] {
		t.Errorf("pasta ilegível apagou itens: %v (antes %v)", got, before)
	}
	// o que sumiu de verdade continua saindo
	os.RemoveAll(filepath.Join(movies, "A (2000)"))
	rescan(t, lib)
	if got := kinds(t, st); got[store.KindMovie] != 1 {
		t.Errorf("filme apagado ficou: %v", got)
	}
}

// Disco montado mas vazio (ou ainda não montado, com a pasta do ponto de
// montagem) não zera a biblioteca.
func TestScanKeepsEmptyRoot(t *testing.T) {
	movies := t.TempDir()
	touch(t, movies, "A (2000)", "A (2000).mkv")
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	lib := library.New(&config.Config{Movies: movies, Data: t.TempDir()}, st)
	rescan(t, lib)
	os.RemoveAll(filepath.Join(movies, "A (2000)"))
	os.Mkdir(filepath.Join(movies, "lost+found"), 0o755)
	rescan(t, lib)
	if got := kinds(t, st); got[store.KindMovie] != 1 {
		t.Errorf("biblioteca vazia apagou tudo: %v", got)
	}
}
