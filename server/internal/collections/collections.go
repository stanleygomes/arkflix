// Package collections guarda as coleções do Cinema (BoxSet do Jellyfin):
// filmes e séries agrupados à mão, em ordem, de cada conta. Apagar a
// coleção só apaga o agrupamento: o item do acervo nunca é tocado.
package collections

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Os itens apontam pro id do acervo sem FK (sobrevivem a um rescan).
func init() {
	store.Register(store.Migration{Name: "collections/001-collections", SQL: `
CREATE TABLE collections (
  id         TEXT PRIMARY KEY, -- 32 hex
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX collections_user ON collections(user_id);
CREATE TABLE collections_items (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL,
  pos           INTEGER NOT NULL,
  PRIMARY KEY (collection_id, item_id)
);
CREATE INDEX collections_items_pos ON collections_items(collection_id, pos);`},
		store.Migration{Name: "collections/002-stamps", SQL: store.NormalizeStampsSQL("collections", "created_at", "updated_at")})
}

// Collection é uma coleção (sem os itens).
type Collection struct {
	ID      string
	UserID  string
	Name    string
	Created time.Time
	Updated time.Time
}

// Collections lê e grava as coleções.
type Collections struct{ st *store.Store }

// New usa o banco do servidor.
func New(st *store.Store) *Collections { return &Collections{st: st} }

// ErrName vem quando o nome está vazio.
var ErrName = errors.New("nome vazio")

func parseTime(s string) time.Time {
	for _, f := range []string{time.RFC3339Nano, "2006-01-02 15:04:05"} {
		if t, err := time.Parse(f, s); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}

const cols = `id, user_id, name, created_at, updated_at`

func (s *Collections) query(ctx context.Context, tail string, args ...any) ([]*Collection, error) {
	rows, err := s.st.DB.QueryContext(ctx, `SELECT `+cols+` FROM collections `+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*Collection
	for rows.Next() {
		var c Collection
		var created, updated string
		if err := rows.Scan(&c.ID, &c.UserID, &c.Name, &created, &updated); err != nil {
			return nil, err
		}
		c.Created, c.Updated = parseTime(created), parseTime(updated)
		out = append(out, &c)
	}
	return out, rows.Err()
}

// Get busca pelo id (32 hex, aceita GUID com hífen).
func (s *Collections) Get(ctx context.Context, id string) (*Collection, error) {
	cs, err := s.query(ctx, `WHERE id = ?`, store.NormalizeID(id))
	if err != nil {
		return nil, err
	}
	if len(cs) == 0 {
		return nil, store.ErrNotFound
	}
	return cs[0], nil
}

// Own lista as do usuário, por nome.
func (s *Collections) Own(ctx context.Context, userID string) ([]*Collection, error) {
	return s.query(ctx, `WHERE user_id = ? ORDER BY name COLLATE NOCASE, id`, userID)
}

// Create cria uma coleção com os itens (repetidos são ignorados).
func (s *Collections) Create(ctx context.Context, userID, name string, itemIDs []string) (*Collection, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, ErrName
	}
	id, now := auth.RandomHex(16), store.Now()
	if _, err := s.st.DB.ExecContext(ctx, `INSERT INTO collections (id, user_id, name, created_at, updated_at) VALUES (?,?,?,?,?)`,
		id, userID, name, now, now); err != nil {
		return nil, err
	}
	if err := s.Add(ctx, id, itemIDs); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// Delete apaga só a coleção (os vínculos vão junto; o acervo não).
func (s *Collections) Delete(ctx context.Context, id string) error {
	res, err := s.st.DB.ExecContext(ctx, `DELETE FROM collections WHERE id = ?`, store.NormalizeID(id))
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return store.ErrNotFound
	}
	return nil
}

// Items devolve os ids na ordem (inclusive de item que sumiu do acervo).
func (s *Collections) Items(ctx context.Context, id string) ([]string, error) {
	return items(ctx, s.st.DB, id)
}

func items(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, id string) ([]string, error) {
	rows, err := q.QueryContext(ctx, `SELECT item_id FROM collections_items WHERE collection_id = ? ORDER BY pos`, store.NormalizeID(id))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// Add acrescenta no fim o que ainda não está (repetido é ignorado).
func (s *Collections) Add(ctx context.Context, id string, itemIDs []string) error {
	id = store.NormalizeID(id)
	// lê dentro da transação: dois Add juntos não repetem a posição
	tx, err := s.st.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	cur, err := items(ctx, tx, id)
	if err != nil {
		return err
	}
	for _, it := range itemIDs {
		it = store.NormalizeID(it)
		if slices.Contains(cur, it) {
			continue
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO collections_items (collection_id, item_id, pos) VALUES (?,?,?)`, id, it, len(cur)); err != nil {
			return err
		}
		cur = append(cur, it)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE collections SET updated_at = ? WHERE id = ?`, store.Now(), id); err != nil {
		return err
	}
	return tx.Commit()
}

// Remove tira os itens da coleção e fecha o buraco na ordem.
func (s *Collections) Remove(ctx context.Context, id string, itemIDs []string) error {
	id = store.NormalizeID(id)
	drop := map[string]bool{}
	for _, it := range itemIDs {
		drop[store.NormalizeID(it)] = true
	}
	tx, err := s.st.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	cur, err := items(ctx, tx, id)
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM collections_items WHERE collection_id = ?`, id); err != nil {
		return err
	}
	pos := 0
	for _, it := range cur {
		if drop[it] {
			continue
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO collections_items (collection_id, item_id, pos) VALUES (?,?,?)`, id, it, pos); err != nil {
			return err
		}
		pos++
	}
	if _, err := tx.ExecContext(ctx, `UPDATE collections SET updated_at = ? WHERE id = ?`, store.Now(), id); err != nil {
		return err
	}
	return tx.Commit()
}
