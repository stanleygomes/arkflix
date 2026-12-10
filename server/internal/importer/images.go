package importer

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/stanleygomes/arkflix/server/internal/metadata"
)

// Tipos de imagem do Jellyfin (enum ImageType) que o arkflix usa.
const (
	jfPrimary  = 0
	jfBackdrop = 2
	jfLogo     = 4
)

// jellyfinImages copia pôster, fundo e logo do Jellyfin (config/metadata) pros
// itens do arkflix que ainda não têm, casando pelo caminho do arquivo.
func (im *Importer) jellyfinImages(ctx context.Context, db *sql.DB) error {
	if !hasTable(ctx, db, "BaseItemImageInfos") {
		im.rep.Note("jellyfin.db sem BaseItemImageInfos: as imagens não foram importadas")
		return nil
	}
	rows, err := db.QueryContext(ctx, `SELECT b.Path, i.Path, i.ImageType
FROM BaseItemImageInfos i JOIN BaseItems b ON b.Id = i.ItemId
WHERE b.Path IS NOT NULL AND b.Path <> '' AND i.Path IS NOT NULL AND i.Path <> ''
ORDER BY b.Path, i.ImageType`)
	if err != nil {
		return err
	}
	byItem := map[string]map[string]string{}
	for rows.Next() {
		var itemPath, imgPath string
		var typ int
		if err := rows.Scan(&itemPath, &imgPath, &typ); err != nil {
			rows.Close()
			return err
		}
		field := map[int]string{jfPrimary: "image", jfBackdrop: "backdrop", jfLogo: "logo"}[typ]
		if field == "" {
			continue
		}
		file := im.metaFile(imgPath)
		if file == "" {
			im.rep.Add("imagens do jellyfin não achadas no disco", 1)
			continue
		}
		it := im.idx.byPath[im.Maps.Apply(itemPath)]
		if it == nil {
			continue // item que o arkflix não tem (o relatório de userdata já lista)
		}
		if byItem[it.ID] == nil {
			byItem[it.ID] = map[string]string{}
		}
		if byItem[it.ID][field] == "" { // a 1ª de cada tipo (o fundo principal)
			byItem[it.ID][field] = file
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	return im.adoptAll(ctx, "jellyfin", byItem)
}

// metaFile acha, na pasta --metadata, o arquivo que o Jellyfin guardou com o
// caminho de dentro do contêiner (".../metadata/library/ab/<id>/poster.jpg").
func (im *Importer) metaFile(p string) string {
	if i := strings.Index(p, "/metadata/"); i >= 0 {
		f := filepath.Join(im.MetaDir, filepath.FromSlash(p[i+len("/metadata/"):]))
		if st, err := os.Stat(f); err == nil && st.Mode().IsRegular() {
			return f
		}
	}
	if st, err := os.Stat(im.Maps.Apply(p)); err == nil && st.Mode().IsRegular() {
		return im.Maps.Apply(p)
	}
	return ""
}

// rommCovers copia a capa de cada ROM casada: resources/roms/<console>/<rom>/cover/big.*
// (ou small.*), achada pelo id da ROM no RomM.
func (im *Importer) rommCovers(ctx context.Context, resources string, roms map[int64]*item) error {
	byItem := map[string]map[string]string{}
	for rid, it := range roms {
		var found string
		for _, name := range []string{"big", "small"} {
			m, _ := filepath.Glob(filepath.Join(resources, "roms", "*", strconv.FormatInt(rid, 10), "cover", name+".*"))
			if len(m) > 0 {
				found = m[0]
				break
			}
		}
		if found == "" {
			im.rep.Add("roms sem capa nos resources", 1)
			continue
		}
		byItem[it.ID] = map[string]string{"image": found}
	}
	return im.adoptAll(ctx, "romm", byItem)
}

func (im *Importer) adoptAll(ctx context.Context, source string, byItem map[string]map[string]string) error {
	for id, from := range byItem {
		n, err := metadata.Adopt(ctx, im.D.Store, im.D.Config.Data, id, source, from, im.Dry)
		if err != nil {
			return err
		}
		im.rep.Add("imagens copiadas ("+source+")", n)
	}
	return nil
}
