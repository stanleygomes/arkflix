package library_test

import (
	"context"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/config"
	"github.com/stanleygomes/arkflix/server/internal/library"
	"github.com/stanleygomes/arkflix/server/internal/store"
	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

// scanned roda o scanner nas pastas do kit num banco separado.
func scanned(t *testing.T, k *testkit.Kit) (*store.Store, *library.Library) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	lib := library.New(k.Config, st)
	if err := lib.Scan(context.Background()); err != nil {
		t.Fatal(err)
	}
	return st, lib
}

func all(t *testing.T, st *store.Store) map[string]*store.Item {
	t.Helper()
	items, err := st.Items(context.Background(), `SELECT `+store.ItemColumns+` FROM items i`)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]*store.Item{}
	for _, it := range items {
		out[it.ID] = it
	}
	return out
}

// TestScanMatchesSeed: escanear as pastas do testkit dá o mesmo acervo que
// Seed grava (o contrato).
func TestScanMatchesSeed(t *testing.T) {
	k := testkit.New(t)
	if k.Config.FFprobe == "" {
		t.Skip("sem ffprobe")
	}
	got, lib := scanned(t, k)
	k.Seed(t)
	want := all(t, k.Store)
	have := all(t, got)
	if n := lib.Status().Count; n != len(want) {
		t.Errorf("Count = %d, quer %d", n, len(want))
	}
	for id, w := range want {
		h := have[id]
		if h == nil {
			t.Errorf("faltou %s %s", w.Kind, w.Path)
			continue
		}
		compare(t, w, h)
	}
	for id, h := range have {
		if want[id] == nil {
			t.Errorf("sobrou %s %s", h.Kind, h.Path)
		}
	}
}

func compare(t *testing.T, w, h *store.Item) {
	t.Helper()
	if math.Abs(w.Duration-h.Duration) > 0.05 {
		t.Errorf("%s: Duration %v != %v", w.Path, h.Duration, w.Duration)
	}
	for _, it := range []*store.Item{w, h} {
		it.RID, it.MTime, it.Duration = 0, 0, 0
		it.AddedAt, it.UpdatedAt = time.Time{}, time.Time{}
	}
	wj, _ := json.MarshalIndent(w, "", " ")
	hj, _ := json.MarshalIndent(h, "", " ")
	if !reflect.DeepEqual(wj, hj) {
		t.Errorf("%s difere:\nscan: %s\nseed: %s", w.Path, hj, wj)
	}
}

// TestRescan: segundo scan não regrava nem chama o ffprobe; arquivo que
// some leva junto o que ficou órfão.
func TestRescan(t *testing.T) {
	k := testkit.New(t)
	if k.Config.FFprobe == "" {
		t.Skip("sem ffprobe")
	}
	st, lib := scanned(t, k)
	ctx := context.Background()
	before := all(t, st)

	k.Config.FFprobe = "/nao/existe/ffprobe" // arquivo igual não pode passar no ffprobe
	if err := lib.Scan(ctx); err != nil {
		t.Fatal(err)
	}
	after := all(t, st)
	for id, b := range before {
		a := after[id]
		if a == nil || a.RID != b.RID || !a.UpdatedAt.Equal(b.UpdatedAt) || len(a.Streams) != len(b.Streams) || a.Duration != b.Duration {
			t.Fatalf("rescan mexeu em %s:\n%+v\n%+v", b.Path, b, a)
		}
	}

	ids := k.Seed(t) // só pelos ids (grava no banco do kit, não no do scan)
	for _, rel := range []string{"musicas/Avulsas/Artista X - Solta.mp3", "Shows/Série de Teste/Season 02/S02E01 - Recomeço.webm",
		"jogos/roms/snes/Outro Jogo (Europe) (En,Fr).sfc"} {
		if err := os.Remove(filepath.Join(k.Root, rel)); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.RemoveAll(filepath.Join(k.Root, "jogos/roms/psx")); err != nil {
		t.Fatal(err)
	}
	if err := lib.Scan(ctx); err != nil {
		t.Fatal(err)
	}
	left := all(t, st)
	for name, id := range map[string]string{"faixa": ids.TrackSolta, "álbum": ids.AlbumSolo, "artista": ids.ArtistX,
		"episódio": ids.Ep3, "temporada": ids.Season2, "rom": ids.RomOutro, "console": ids.PSX, "disco": ids.RomDisco, "bios": ids.BiosPSX} {
		if left[id] != nil {
			t.Errorf("%s devia ter sumido", name)
		}
	}
	for name, id := range map[string]string{"série": ids.Series, "temporada 1": ids.Season1, "snes": ids.SNES, "rom": ids.RomSuper, "álbum": ids.Album} {
		if left[id] == nil {
			t.Errorf("%s sumiu", name)
		}
	}
}

// TestMissingRoot: pasta configurada que não existe (disco desmontado) não
// apaga o que já estava no banco.
func TestMissingRoot(t *testing.T) {
	k := testkit.New(t)
	st, lib := scanned(t, k)
	n := len(all(t, st))
	k.Config.Movies = filepath.Join(k.Root, "sumiu")
	if err := lib.Scan(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := len(all(t, st)); got != n {
		t.Fatalf("itens: %d -> %d", n, got)
	}
}

func TestScanCanceled(t *testing.T) {
	k := testkit.New(t)
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := library.New(k.Config, st).Scan(ctx); err == nil {
		t.Fatal("scan cancelado devia dar erro")
	}
}

// TestScanNoFFprobe: sem ffprobe o acervo sai igual, só sem duração/faixas.
func TestScanNoFFprobe(t *testing.T) {
	k := testkit.New(t)
	k.Config.FFprobe = ""
	st, _ := scanned(t, k)
	ids := k.Seed(t)
	have := all(t, st)
	if len(have) != len(all(t, k.Store)) {
		t.Fatalf("itens: %d", len(have))
	}
	bip := have[ids.TrackBip]
	if bip.Name != "Bip" || bip.Duration != 0 || len(bip.Streams) != 1 || bip.Streams[0].Codec != "mp3" {
		t.Fatalf("%+v", bip)
	}
	if mv := have[ids.MovieBig]; len(mv.Streams) != 1 || mv.Streams[0].External == "" {
		t.Fatalf("%+v", mv.Streams)
	}
}

// TestRescanCompilation: faixa de outro artista que chega depois numa pasta
// sem tag de artista do álbum vira coletânea, igual a um scan do zero.
func TestRescanCompilation(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Data: t.TempDir(), Music: dir}
	write := func(rel string) {
		p := filepath.Join(dir, rel)
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte("sem tag"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	albums := func(st *store.Store) map[string]string {
		items, err := st.Items(context.Background(), `SELECT `+store.ItemColumns+` FROM items i WHERE i.kind = 'album'`)
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]string{}
		for _, it := range items {
			out[it.Name+"|"+it.AlbumArtist] = it.ID
		}
		return out
	}
	open := func() *store.Store {
		st, err := store.Open(":memory:")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { st.Close() })
		return st
	}
	ctx := context.Background()
	write("Disco/Ana - Um.mp3")
	inc := open()
	lib := library.New(cfg, inc)
	if err := lib.Scan(ctx); err != nil {
		t.Fatal(err)
	}
	write("Disco/Bia - Dois.mp3")
	if err := lib.Scan(ctx); err != nil {
		t.Fatal(err)
	}
	fresh := open()
	if err := library.New(cfg, fresh).Scan(ctx); err != nil {
		t.Fatal(err)
	}
	if got, want := albums(inc), albums(fresh); !reflect.DeepEqual(got, want) {
		t.Fatalf("rescan: %v\ndo zero: %v", got, want)
	}
}

// TestScanSymlink: arquivo que é link simbólico entra com o tamanho e a data
// do arquivo de verdade, não os do link.
func TestScanSymlink(t *testing.T) {
	root, real := t.TempDir(), t.TempDir()
	data := make([]byte, 4096)
	write := func(p string) {
		if err := os.WriteFile(p, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	link := func(target, p string) {
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.Symlink(target, p); err != nil {
			t.Skip("sem link simbólico:", err)
		}
	}
	write(filepath.Join(real, "filme.mkv"))
	write(filepath.Join(real, "jogo.sfc"))
	write(filepath.Join(real, "bios.bin"))
	link(filepath.Join(real, "filme.mkv"), filepath.Join(root, "Movies", "Filme (2020).mkv"))
	link(filepath.Join(real, "jogo.sfc"), filepath.Join(root, "jogos", "roms", "snes", "Jogo (USA).sfc"))
	link(filepath.Join(real, "bios.bin"), filepath.Join(root, "jogos", "bios", "snes", "bios.bin"))
	cfg := &config.Config{Data: t.TempDir(), Movies: filepath.Join(root, "Movies"), Games: filepath.Join(root, "jogos")}
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if err := library.New(cfg, st).Scan(context.Background()); err != nil {
		t.Fatal(err)
	}
	items, err := st.Items(context.Background(), `SELECT `+store.ItemColumns+` FROM items i WHERE i.kind IN ('movie','rom','firmware')`)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 3 {
		t.Fatalf("itens: %d", len(items))
	}
	for _, it := range items {
		if it.Size != int64(len(data)) {
			t.Errorf("%s %s: Size = %d, quer %d", it.Kind, it.Path, it.Size, len(data))
		}
		if f := it.Files(); it.Kind == store.KindRom && (len(f) != 1 || f[0].Size != int64(len(data))) {
			t.Errorf("arquivos da rom: %+v", f)
		}
	}
}

// TestSubsLongestName: a legenda é do vídeo de nome mais comprido que casar
// ("Filme.Estendido.pt.srt" é do "Filme.Estendido.mkv", não do "Filme.mkv").
func TestSubsLongestName(t *testing.T) {
	root := t.TempDir()
	for _, n := range []string{"Filme.mkv", "Filme.Estendido.mkv", "Filme.Estendido.pt.srt", "Filme.en.srt"} {
		if err := os.WriteFile(filepath.Join(root, n), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	cfg := &config.Config{Data: t.TempDir(), Movies: root}
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if err := library.New(cfg, st).Scan(context.Background()); err != nil {
		t.Fatal(err)
	}
	subs := func(file string) []string {
		it, err := st.Item(context.Background(), store.ID(store.KindMovie, filepath.Join(root, file)))
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, s := range it.Streams {
			if s.External != "" {
				out = append(out, filepath.Base(s.External))
			}
		}
		return out
	}
	if got := subs("Filme.mkv"); !reflect.DeepEqual(got, []string{"Filme.en.srt"}) {
		t.Errorf("Filme.mkv: %v", got)
	}
	if got := subs("Filme.Estendido.mkv"); !reflect.DeepEqual(got, []string{"Filme.Estendido.pt.srt"}) {
		t.Errorf("Filme.Estendido.mkv: %v", got)
	}
}
