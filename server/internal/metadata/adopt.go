package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/stanleygomes/arkflix/server/internal/library"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Adopt copia imagens que já existem (as do Jellyfin e do RomM antigos) pro
// item: campo (image, backdrop, logo) → arquivo de origem. Só preenche campo
// vazio, igual aos provedores da internet, e anota em Extra["meta"] pra o
// rescan não perder. Devolve quantos campos preencheu. dryRun só conta.
func Adopt(ctx context.Context, st *store.Store, data, id, source string, from map[string]string, dryRun bool) (int, error) {
	it, err := st.Item(ctx, id)
	if err != nil {
		return 0, err
	}
	m := readMeta(it)
	dst := map[string]*string{"image": &it.Image, "backdrop": &it.Backdrop, "logo": &it.Logo}
	filled := 0
	for _, field := range []string{"image", "backdrop", "logo"} {
		src := from[field]
		if src == "" || *dst[field] != "" {
			continue
		}
		if dryRun {
			filled++
			continue
		}
		name := fileNames[field]
		ext := strings.ToLower(filepath.Ext(src))
		if ext != ".png" && ext != ".webp" {
			ext = ".jpg"
		}
		dir := filepath.Join(data, "metadata", id)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return filled, err
		}
		out := filepath.Join(dir, name+ext)
		if err := copyImage(src, out); err != nil {
			return filled, fmt.Errorf("%s: %w", src, err)
		}
		*dst[field] = out
		if !slices.Contains(m.Fields, field) {
			m.Fields = append(m.Fields, field)
		}
		filled++
	}
	if filled == 0 || dryRun {
		return filled, nil
	}
	if m.Source == "" {
		m.Source = source
	}
	it.Extra[library.MetaKey] = m.toMap()
	extra, _ := json.Marshal(it.Extra)
	_, err = st.DB.ExecContext(ctx, `UPDATE items SET image=?, backdrop=?, logo=?, extra=?, updated_at=? WHERE id=?`,
		it.Image, it.Backdrop, it.Logo, string(extra), store.Now(), it.ID)
	return filled, err
}

func copyImage(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	part := to + ".part"
	out, err := os.Create(part)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(part)
		return err
	}
	if err := out.Close(); err != nil {
		os.Remove(part)
		return err
	}
	return os.Rename(part, to)
}
