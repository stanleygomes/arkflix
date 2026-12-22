package romm_test

import (
	"testing"

	_ "github.com/stanleygomes/arkflix/server/internal/api/romm"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Datas gravadas antes do formato fixo (RFC3339Nano sem zeros ou
// CURRENT_TIMESTAMP) são reescritas na migração: a ordem do texto vira a
// do tempo também nas linhas antigas.
func TestStampMigration(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		`INSERT INTO users (id, name, pass_hash, pass_enc) VALUES ('u', 'ana', '', '')`,
		`INSERT INTO romm_assets (kind, user_id, rom_rid, file_name, file_path, created_at, updated_at) VALUES ('saves','u',1,'a.srm','x','2026-03-01 10:00:00','2026-03-01T10:00:00.5Z')`,
		`DELETE FROM migrations WHERE name = 'romm/003-stamps'`,
	} {
		if _, err := st.DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	st.Close()
	if st, err = store.Open(dir); err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	var got string
	if err := st.DB.QueryRow(`SELECT created_at || '|' || updated_at FROM romm_assets`).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got != "2026-03-01T10:00:00.000000000Z|2026-03-01T10:00:00.500000000Z" {
		t.Errorf("datas: %q", got)
	}
}
