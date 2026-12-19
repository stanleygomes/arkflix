package admin

import (
	"context"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// diskJSON: espaço do disco onde mora uma pasta.
type diskJSON struct {
	Path  string `json:"path"`
	Total uint64 `json:"total"`
	Free  uint64 `json:"free"`
	Used  uint64 `json:"used"`
}

// GET /metrics: números do servidor (processo, banco, disco, acervo e uso).
func (a *api) metrics(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	ctx := r.Context()
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)

	counts := map[string]int{}
	rows, err := a.d.Store.DB.QueryContext(ctx, `SELECT kind, COUNT(*) FROM items GROUP BY kind`)
	if err != nil {
		internal(w, err)
		return
	}
	var size int64
	for rows.Next() {
		var k string
		var n int
		if err := rows.Scan(&k, &n); err == nil {
			counts[k] = n
		}
	}
	rows.Close()
	a.d.Store.DB.QueryRowContext(ctx, `SELECT COALESCE(SUM(size),0) FROM items WHERE kind IN (?,?,?,?)`,
		store.KindMovie, store.KindEpisode, store.KindTrack, store.KindRom).Scan(&size)

	var users, tokens, active int
	since := time.Now().Add(-15 * time.Minute).UTC().Format(time.RFC3339Nano)
	a.d.Store.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM users`).Scan(&users)
	a.d.Store.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM tokens WHERE kind = ?`, auth.KindAPI).Scan(&tokens)
	a.d.Store.DB.QueryRowContext(ctx, `SELECT COUNT(DISTINCT user_id) FROM tokens WHERE last_used >= ?`, since).Scan(&active)

	cfg := a.d.Config
	disks := map[string]diskJSON{}
	for name, p := range map[string]string{"data": cfg.Data, "movies": cfg.Movies, "shows": cfg.Shows, "music": cfg.Music, "games": cfg.Games} {
		if p == "" {
			continue
		}
		if total, free, err := diskUsage(p); err == nil {
			disks[name] = diskJSON{Path: p, Total: total, Free: free, Used: total - free}
		}
	}
	var dbSize int64
	a.d.Store.DB.QueryRowContext(ctx, `SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()`).Scan(&dbSize)
	byKind, byLib, largest, err := a.librarySizes(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	sc := a.d.Library.Status()
	out := map[string]any{
		"version": a.d.Version, "startedAt": date(a.started), "uptimeSeconds": int(time.Since(a.started).Seconds()),
		"process": map[string]any{"goroutines": runtime.NumGoroutine(), "heapBytes": ms.HeapAlloc,
			"sysBytes": ms.Sys, "gcCycles": ms.NumGC, "cpus": runtime.NumCPU()},
		"database": map[string]any{"bytes": dbSize},
		"disks":    disks,
		"library": map[string]any{"counts": counts, "mediaBytes": size, "bytesByKind": byKind,
			"bytesByLibrary": byLib, "largest": largest},
		"users": map[string]any{"total": users, "activeLast15m": active, "apiTokens": tokens},
		"scan":  map[string]any{"running": sc.Running, "finishedAt": date(sc.Finished), "count": sc.Count, "error": sc.Error},
	}
	if r.URL.Query().Get("disk") == "1" {
		out["folders"] = a.folderSizes(ctx)
	}
	writeJSON(w, http.StatusOK, out)
}

// librarySizes: bytes por tipo e por biblioteca (do banco) e os maiores
// filmes, séries (soma dos episódios), álbuns e consoles.
func (a *api) librarySizes(ctx context.Context) (map[string]int64, map[string]int64, map[string][]map[string]any, error) {
	byKind, byLib := map[string]int64{}, map[string]int64{}
	rows, err := a.d.Store.DB.QueryContext(ctx, `SELECT kind, library, COALESCE(SUM(size),0) FROM items
WHERE kind IN (?,?,?,?,?) GROUP BY kind, library`,
		store.KindMovie, store.KindEpisode, store.KindTrack, store.KindRom, store.KindFirmware)
	if err != nil {
		return nil, nil, nil, err
	}
	for rows.Next() {
		var k, l string
		var n int64
		if err := rows.Scan(&k, &l, &n); err != nil {
			rows.Close()
			return nil, nil, nil, err
		}
		byKind[k] += n
		byLib[l] += n
	}
	rows.Close()
	largest := map[string][]map[string]any{}
	top := func(name, q string, args ...any) error {
		rows, err := a.d.Store.DB.QueryContext(ctx, q, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		list := []map[string]any{}
		for rows.Next() {
			var id, n string
			var size int64
			if err := rows.Scan(&id, &n, &size); err != nil {
				return err
			}
			list = append(list, map[string]any{"id": id, "name": n, "bytes": size})
		}
		largest[name] = list
		return rows.Err()
	}
	sum := func(parentCol, kind, childKind string) string {
		return `SELECT p.id, p.name, SUM(c.size) AS t FROM items c JOIN items p ON p.id = c.` + parentCol +
			` WHERE p.kind = '` + kind + `' AND c.kind = '` + childKind + `' GROUP BY p.id ORDER BY t DESC LIMIT 10`
	}
	for _, q := range []struct{ name, sql string }{
		{"movies", `SELECT id, name, size FROM items WHERE kind = 'movie' ORDER BY size DESC LIMIT 10`},
		{"series", sum("series_id", store.KindSeries, store.KindEpisode)},
		{"albums", sum("album_id", store.KindAlbum, store.KindTrack)},
		{"platforms", sum("parent_id", store.KindPlatform, store.KindRom)},
	} {
		if err := top(q.name, q.sql); err != nil {
			return nil, nil, nil, err
		}
	}
	return byKind, byLib, largest, nil
}

// folderSize: bytes e arquivos debaixo de uma pasta (lento em acervo grande:
// só com ?disk=1). Para quando a requisição é cancelada.
func folderSize(ctx context.Context, root string) (bytes, files int64, err error) {
	err = filepath.WalkDir(root, func(_ string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil // pasta sem permissão: pula
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if d.Type().IsRegular() {
			if info, err := d.Info(); err == nil {
				bytes += info.Size()
				files++
			}
		}
		return nil
	})
	return bytes, files, err
}

// folderSizes: o tamanho real de cada biblioteca, dos escondidos e de cada
// pasta dos dados (caches, saves, certificados...).
func (a *api) folderSizes(ctx context.Context) []map[string]any {
	cfg := a.d.Config
	type dir struct{ name, path string }
	dirs := []dir{{"movies", cfg.Movies}, {"shows", cfg.Shows}, {"music", cfg.Music}, {"games", cfg.Games}, {"hidden", cfg.Hidden}}
	if entries, err := os.ReadDir(cfg.Data); err == nil {
		for _, e := range entries {
			if e.IsDir() {
				dirs = append(dirs, dir{"data/" + e.Name(), filepath.Join(cfg.Data, e.Name())})
			}
		}
	}
	out := []map[string]any{}
	for _, d := range dirs {
		if d.path == "" {
			continue
		}
		if _, err := os.Stat(d.path); err != nil {
			continue
		}
		b, n, err := folderSize(ctx, d.path)
		if err != nil {
			break // requisição cancelada
		}
		out = append(out, map[string]any{"name": d.name, "path": d.path, "bytes": b, "files": n})
	}
	return out
}
