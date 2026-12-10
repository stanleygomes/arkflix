package importer

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
)

const jfImagesDDL = `CREATE TABLE "BaseItemImageInfos" (
  "Id" TEXT NOT NULL PRIMARY KEY, "Path" TEXT NULL, "ImageType" INTEGER NOT NULL, "ItemId" TEXT NOT NULL
);`

func TestJellyfinImages(t *testing.T) {
	ctx := context.Background()
	k, ids := kit(t)
	k.Store.DB.Exec(`UPDATE items SET image='', backdrop='', logo='' WHERE id=?`, ids.MovieBig)
	meta := t.TempDir()
	poster := filepath.Join(meta, "library", "11", "11111111000000000000000000000001", "poster.jpg")
	os.MkdirAll(filepath.Dir(poster), 0o755)
	os.WriteFile(poster, []byte("pôster do jellyfin"), 0o644)
	back := filepath.Join(filepath.Dir(poster), "backdrop.png")
	os.WriteFile(back, []byte("fundo"), 0o644)

	db := jellyfinFixture(t)
	if err := execOn(db, jfImagesDDL,
		`INSERT INTO BaseItemImageInfos VALUES
  ('a', '/config/metadata/library/11/11111111000000000000000000000001/poster.jpg', 0, '`+jfMovie+`'),
  ('b', '/config/metadata/library/11/11111111000000000000000000000001/backdrop.png', 2, '`+jfMovie+`'),
  ('c', '/config/metadata/library/99/sumiu/poster.jpg', 0, '`+jfEp1+`'),
  ('d', '/config/metadata/library/11/x/screenshot.jpg', 8, '`+jfMovie+`')`); err != nil {
		t.Fatal(err)
	}

	im, _ := newImporter(k, "/media="+k.Root)
	im.MetaDir = meta
	im.Dry = true
	if err := im.Jellyfin(ctx, db); err != nil {
		t.Fatal(err)
	}
	if im.Report().Count("imagens copiadas (jellyfin)") != 2 {
		t.Fatalf("dry-run: %+v", im.Report().n)
	}
	if it, _ := k.Store.Item(ctx, ids.MovieBig); it.Image != "" {
		t.Fatal("dry-run gravou")
	}

	im, _ = newImporter(k, "/media="+k.Root)
	im.MetaDir = meta
	if err := im.Jellyfin(ctx, db); err != nil {
		t.Fatal(err)
	}
	r := im.Report()
	if r.Count("imagens copiadas (jellyfin)") != 2 || r.Count("imagens do jellyfin não achadas no disco") != 1 {
		t.Fatalf("%+v", r.n)
	}
	it, err := k.Store.Item(ctx, ids.MovieBig)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := os.ReadFile(it.Image)
	if string(body) != "pôster do jellyfin" || filepath.Base(it.Image) != "poster.jpg" || filepath.Base(it.Backdrop) != "backdrop.png" {
		t.Fatalf("%q %q %q", it.Image, it.Backdrop, body)
	}

	// de novo: campo já cheio não é tocado
	im, _ = newImporter(k, "/media="+k.Root)
	im.MetaDir = meta
	if err := im.Jellyfin(ctx, db); err != nil {
		t.Fatal(err)
	}
	if n := im.Report().Count("imagens copiadas (jellyfin)"); n != 0 {
		t.Fatalf("repetiu: %d", n)
	}
}

func TestRomMCovers(t *testing.T) {
	ctx := context.Background()
	k, ids := kit(t)
	src, assets := rommFixture(t)
	res := t.TempDir()
	big := filepath.Join(res, "roms", "1", "10", "cover", "big.webp")
	os.MkdirAll(filepath.Dir(big), 0o755)
	os.WriteFile(big, []byte("capa grande"), 0o644)
	small := filepath.Join(res, "roms", "2", "11", "cover", "small.png")
	os.MkdirAll(filepath.Dir(small), 0o755)
	os.WriteFile(small, []byte("capa pequena"), 0o644)

	im, _ := newImporter(k, "/romm/library="+k.Config.Games)
	if err := im.RomM(ctx, src, RomMOptions{Assets: assets, Resources: res}); err != nil {
		t.Fatal(err)
	}
	r := im.Report()
	if r.Count("imagens copiadas (romm)") != 2 {
		t.Fatalf("%+v", r.n)
	}
	it, _ := k.Store.Item(ctx, ids.RomSuper)
	body, _ := os.ReadFile(it.Image)
	if string(body) != "capa grande" || filepath.Ext(it.Image) != ".webp" {
		t.Fatalf("%q %q", it.Image, body)
	}
	it, _ = k.Store.Item(ctx, ids.RomDisco)
	if body, _ = os.ReadFile(it.Image); string(body) != "capa pequena" {
		t.Fatalf("disco: %q", body)
	}
}

func execOn(file string, stmts ...string) error {
	db, err := sql.Open("sqlite", "file:"+file)
	if err != nil {
		return err
	}
	defer db.Close()
	for _, q := range stmts {
		if _, err := db.Exec(q); err != nil {
			return err
		}
	}
	return nil
}
