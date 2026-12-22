package store

import (
	"context"
	"sync"
	"testing"
)

// Vários relatórios de progresso ao mesmo tempo não podem perder execução:
// ler, mudar e gravar o estado é uma coisa só.
func TestUpdateUserDataConcurrent(t *testing.T) {
	ctx := context.Background()
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if _, err := s.DB.Exec(`INSERT INTO users (id, name, pass_hash, pass_enc) VALUES ('u', 'ana', '', '')`); err != nil {
		t.Fatal(err)
	}
	const n = 40
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := s.UpdateUserData(ctx, "u", "item", func(d *UserData) { d.PlayCount++ })
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	d, err := s.UserData(ctx, "u", "item")
	if err != nil || d.PlayCount != n {
		t.Errorf("PlayCount = %d (quer %d) %v", d.PlayCount, n, err)
	}
}
