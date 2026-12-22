package store

import (
	"os"
	"path/filepath"
	"testing"
)

// --data com ? ou # (ou %) no caminho quebrava a URI do SQLite: o banco ia
// pra outro lugar ou a abertura falhava.
func TestOpenOddPath(t *testing.T) {
	for _, name := range []string{"a?b", "c#d", "e%3fx", "f g"} {
		dir := filepath.Join(t.TempDir(), name)
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		s, err := Open(dir)
		if err != nil {
			t.Errorf("%q: %v", name, err)
			continue
		}
		var mode string
		s.DB.QueryRow(`PRAGMA journal_mode`).Scan(&mode)
		s.Close()
		if _, err := os.Stat(filepath.Join(dir, "arkflix.db")); err != nil {
			t.Errorf("%q: banco fora do lugar: %v", name, err)
		}
		if mode != "wal" {
			t.Errorf("%q: pragmas perdidos (journal_mode=%s)", name, mode)
		}
	}
}
