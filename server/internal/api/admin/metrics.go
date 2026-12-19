package admin

import (
	"net/http"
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
	sc := a.d.Library.Status()
	writeJSON(w, http.StatusOK, map[string]any{
		"version": a.d.Version, "startedAt": date(a.started), "uptimeSeconds": int(time.Since(a.started).Seconds()),
		"process": map[string]any{"goroutines": runtime.NumGoroutine(), "heapBytes": ms.HeapAlloc,
			"sysBytes": ms.Sys, "gcCycles": ms.NumGC, "cpus": runtime.NumCPU()},
		"database": map[string]any{"bytes": dbSize},
		"disks":    disks,
		"library":  map[string]any{"counts": counts, "mediaBytes": size},
		"users":    map[string]any{"total": users, "activeLast15m": active, "apiTokens": tokens},
		"scan":     map[string]any{"running": sc.Running, "finishedAt": date(sc.Finished), "count": sc.Count, "error": sc.Error},
	})
}
