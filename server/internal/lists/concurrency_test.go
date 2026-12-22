package lists_test

import (
	"context"
	"fmt"
	"sync"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/lists"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Edit em paralelo não pode falhar com "database is locked" nem perder item.
func TestEditConcurrent(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if _, err := st.DB.Exec(`INSERT INTO users (id, name, pass_hash, pass_enc) VALUES ('u', 'ana', '', '')`); err != nil {
		t.Fatal(err)
	}
	ls := lists.New(st)
	l, err := ls.Create(ctx, "u", "Fila")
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
			errs <- ls.Add(ctx, l.ID, []string{fmt.Sprintf("%032x", i)})
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	es, err := ls.Entries(ctx, l.ID)
	if err != nil || len(es) != n {
		t.Errorf("entradas: %d (quer %d) %v", len(es), n, err)
	}
}
