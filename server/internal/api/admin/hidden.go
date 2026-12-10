package admin

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

func init() {
	store.Register(store.Migration{Name: "admin/001-hidden", SQL: `
CREATE TABLE hidden (
  id         TEXT PRIMARY KEY,            -- 32 hex
  item_id    TEXT NOT NULL,               -- id que o item tinha no acervo
  kind       TEXT NOT NULL,
  name       TEXT NOT NULL,
  library    TEXT NOT NULL,
  moves      TEXT NOT NULL,               -- JSON: [{src, dst}] (caminhos absolutos)
  hidden_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  hidden_by  TEXT NOT NULL DEFAULT ''
);`})
}

// hiddenMove é um arquivo ou pasta movido pra escondidos.
type hiddenMove struct {
	Src string `json:"src"` // onde estava
	Dst string `json:"dst"` // onde está agora
}

func (a *api) recordHidden(ctx context.Context, it *store.Item, u *auth.User, moves []hiddenMove) error {
	b, _ := json.Marshal(moves)
	raw := make([]byte, 16)
	_, _ = rand.Read(raw)
	by := ""
	if u != nil {
		by = u.Name
	}
	_, err := a.d.Store.DB.ExecContext(ctx, `INSERT INTO hidden (id, item_id, kind, name, library, moves, hidden_by)
VALUES (?, ?, ?, ?, ?, ?, ?)`, hex.EncodeToString(raw), it.ID, it.Kind, it.Name, it.Library, string(b), by)
	return err
}

type hiddenJSON struct {
	ID       string   `json:"id"`
	ItemID   string   `json:"itemId"`
	Kind     string   `json:"kind"`
	Name     string   `json:"name"`
	Library  string   `json:"library"`
	Paths    []string `json:"paths"` // caminho original (relativo à pasta da biblioteca)
	HiddenAt *string  `json:"hiddenAt"`
	HiddenBy string   `json:"hiddenBy"`
}

type hiddenRow struct {
	hiddenJSON
	moves []hiddenMove
}

func (a *api) hiddenRows(ctx context.Context, where string, args ...any) ([]hiddenRow, error) {
	rows, err := a.d.Store.DB.QueryContext(ctx, `SELECT id, item_id, kind, name, library, moves, hidden_at, hidden_by
FROM hidden `+where+` ORDER BY hidden_at DESC, rowid DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []hiddenRow
	for rows.Next() {
		var h hiddenRow
		var moves, at string
		if err := rows.Scan(&h.ID, &h.ItemID, &h.Kind, &h.Name, &h.Library, &moves, &at, &h.HiddenBy); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(moves), &h.moves)
		root, _ := a.libRoot(h.Library)
		h.Paths = []string{}
		for _, m := range h.moves {
			if rel, err := filepath.Rel(root, m.Src); err == nil && root != "" {
				h.Paths = append(h.Paths, filepath.ToSlash(rel))
			} else {
				h.Paths = append(h.Paths, filepath.ToSlash(m.Src))
			}
		}
		if t, err := time.Parse("2006-01-02 15:04:05", at); err == nil {
			h.HiddenAt = date(t)
		} else if t, err := time.Parse(time.RFC3339, at); err == nil {
			h.HiddenAt = date(t)
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// GET /hidden: o que foi escondido (admin).
func (a *api) listHidden(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	rows, err := a.hiddenRows(r.Context(), "")
	if err != nil {
		internal(w, err)
		return
	}
	out := make([]hiddenJSON, 0, len(rows))
	for _, h := range rows {
		out = append(out, h.hiddenJSON)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": out, "writable": a.d.Config.Writable})
}

func (a *api) oneHidden(w http.ResponseWriter, r *http.Request) (*hiddenRow, bool) {
	rows, err := a.hiddenRows(r.Context(), "WHERE id = ?", r.PathValue("id"))
	if err != nil {
		internal(w, err)
		return nil, false
	}
	if len(rows) == 0 {
		fail(w, http.StatusNotFound, "não encontrado")
		return nil, false
	}
	return &rows[0], true
}

// POST /hidden/{id}/restore: devolve pro lugar de origem e roda o scan.
func (a *api) restoreHidden(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	if !a.d.Config.Writable {
		failErr(w, errReadOnly)
		return
	}
	h, ok := a.oneHidden(w, r)
	if !ok {
		return
	}
	for _, m := range h.moves {
		if _, err := os.Lstat(m.Src); err == nil {
			fail(w, http.StatusConflict, "já existe no lugar de origem: "+filepath.ToSlash(m.Src))
			return
		}
		if _, err := os.Lstat(m.Dst); err != nil {
			fail(w, http.StatusConflict, "o arquivo escondido não está mais lá")
			return
		}
	}
	for i, m := range h.moves {
		if err := move(m.Dst, m.Src); err != nil {
			for _, done := range h.moves[:i] {
				_ = move(done.Src, done.Dst)
			}
			internal(w, err)
			return
		}
	}
	if _, err := a.d.Store.DB.ExecContext(r.Context(), `DELETE FROM hidden WHERE id = ?`, h.ID); err != nil {
		internal(w, err)
		return
	}
	a.d.Library.Trigger()
	w.WriteHeader(http.StatusNoContent)
}

// DELETE /hidden/{id}: apaga de vez do disco (só admin, só com writable).
func (a *api) purgeHidden(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	if !a.d.Config.Writable {
		failErr(w, errReadOnly)
		return
	}
	h, ok := a.oneHidden(w, r)
	if !ok {
		return
	}
	hiddenRoot := a.d.Config.Hidden
	for _, m := range h.moves {
		if hiddenRoot == "" || !inside(hiddenRoot, m.Dst) {
			fail(w, http.StatusBadRequest, "caminho fora da pasta de escondidos")
			return
		}
	}
	for _, m := range h.moves {
		if err := os.RemoveAll(m.Dst); err != nil {
			internal(w, err)
			return
		}
	}
	if _, err := a.d.Store.DB.ExecContext(r.Context(), `DELETE FROM hidden WHERE id = ?`, h.ID); err != nil {
		internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
