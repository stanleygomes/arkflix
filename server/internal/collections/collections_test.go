package collections_test

import (
	"context"
	"fmt"
	"sync"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/collections"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Add em paralelo na mesma coleção: nenhum item some e a ordem não repete.
func TestAddConcurrent(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if _, err := st.DB.Exec(`INSERT INTO users (id, name, pass_hash, pass_enc) VALUES ('u', 'ana', '', '')`); err != nil {
		t.Fatal(err)
	}
	cs := collections.New(st)
	c, err := cs.Create(ctx, "u", "Jogos", nil)
	if err != nil {
		t.Fatal(err)
	}
	const n = 30
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- cs.Add(ctx, c.ID, []string{fmt.Sprintf("%032x", i)})
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	got, err := cs.Items(ctx, c.ID)
	if err != nil || len(got) != n {
		t.Fatalf("itens: %d (quer %d) %v", len(got), n, err)
	}
	var pos int
	st.DB.QueryRow(`SELECT COUNT(DISTINCT pos) FROM collections_items WHERE collection_id = ?`, c.ID).Scan(&pos)
	if pos != n {
		t.Errorf("posições distintas: %d (quer %d)", pos, n)
	}
}
