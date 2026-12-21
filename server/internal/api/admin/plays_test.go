package admin_test

import (
	"context"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/store"
	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

func TestPlays(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	for _, p := range []store.Play{
		{UserID: e.k.AdminUser.ID, ItemID: e.ids.TrackBip, Event: store.PlayStart},
		{UserID: e.k.PlainUser.ID, ItemID: e.ids.MovieBig, Event: store.PlayStart},
		{UserID: e.k.PlainUser.ID, ItemID: e.ids.TrackBop, Event: store.PlayDone},
	} {
		if err := e.k.Store.LogPlay(ctx, p); err != nil {
			t.Fatal(err)
		}
	}
	type page struct{ Items []store.Play }
	var all, mine, music, one page
	e.must(200, "GET", "/api/v1/plays", e.admin, nil, &all)
	if len(all.Items) != 3 {
		t.Fatalf("admin vê todos: %+v", all)
	}
	e.must(200, "GET", "/api/v1/plays", e.nina, nil, &mine)
	if len(mine.Items) != 2 || mine.Items[0].User != testkit.User {
		t.Fatalf("usuário vê o seu: %+v", mine)
	}
	e.must(200, "GET", "/api/v1/plays?user="+testkit.User+"&library=music&days=1", e.admin, nil, &music)
	if len(music.Items) != 1 || music.Items[0].ItemID != e.ids.TrackBop {
		t.Fatalf("filtros: %+v", music)
	}
	e.must(200, "GET", "/api/v1/plays?limit=1", e.admin, nil, &one)
	if len(one.Items) != 1 {
		t.Fatalf("limit: %+v", one)
	}
	e.must(403, "GET", "/api/v1/plays?user="+testkit.Admin, e.nina, nil, nil)
	e.must(404, "GET", "/api/v1/plays?user=ninguem", e.admin, nil, nil)
	e.must(400, "GET", "/api/v1/plays?library=livros", e.admin, nil, nil)
	e.must(400, "GET", "/api/v1/plays?days=0", e.admin, nil, nil)
}
