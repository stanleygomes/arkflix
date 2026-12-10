package arkserver_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/arkserver"
	"github.com/stanleygomes/arkflix/desktop/internal/fixture"
)

func fake(t *testing.T) (*fixture.FakeArk, *arkserver.Client) {
	t.Helper()
	f := fixture.NewFakeArk()
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	return f, &arkserver.Client{Base: srv.URL, Token: "tok-stanley", Jellyfin: true}
}

func TestInfo(t *testing.T) {
	_, c := fake(t)
	info, err := arkserver.GetInfo(context.Background(), nil, c.Base+"/")
	if err != nil || info.Product != arkserver.Product || !info.Has("lists") || info.Has("nada") {
		t.Fatalf("info: %+v %v", info, err)
	}
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte(`{"product":"jellyfin"}`))
	}))
	defer other.Close()
	if _, err := arkserver.GetInfo(context.Background(), nil, other.URL); err == nil {
		t.Fatal("outro produto não é arkflix-server")
	}
	none := httptest.NewServer(http.NotFoundHandler())
	defer none.Close()
	if _, err := arkserver.GetInfo(context.Background(), nil, none.URL); err == nil {
		t.Fatal("sem a rota não é arkflix-server")
	}
}

func TestAuth(t *testing.T) {
	f, c := fake(t)
	ctx := context.Background()
	if me, err := c.Me(ctx); err != nil || me.Name != "stanley" || !me.Admin {
		t.Fatalf("me pelo token do Jellyfin: %+v %v", me, err)
	}
	romm := &arkserver.Client{Base: c.Base, Token: "token-do-app"}
	if _, err := romm.Me(ctx); err != nil {
		t.Fatalf("me pelo token do RomM: %v", err)
	}
	if got := f.Auths(); !slices.Equal(got, []string{"jellyfin", "romm"}) {
		t.Fatalf("cabeçalhos: %v", got)
	}
	bad := &arkserver.Client{Base: c.Base, Token: "x", Jellyfin: true}
	if _, err := bad.Me(ctx); !errors.Is(err, arkserver.ErrAuth) {
		t.Fatalf("token errado: %v", err)
	}
}

func TestLists(t *testing.T) {
	f, c := fake(t)
	ctx := context.Background()
	lists, err := c.Lists(ctx)
	if err != nil || len(lists) != 1 || lists[0].Count != 5 || lists[0].Items != nil {
		t.Fatalf("listas: %+v %v", lists, err)
	}
	l, err := c.List(ctx, lists[0].ID)
	if err != nil || len(l.Items) != 5 || l.Items[2].Kind != "rom" || l.Items[2].RID != 1 || l.Items[0].Image != "/arkflix/api/items/m1/image" {
		t.Fatalf("itens: %+v %v", l, err)
	}
	n, err := c.CreateList(ctx, "Pra Nina")
	if err != nil || n.Name != "Pra Nina" {
		t.Fatalf("criar: %+v %v", n, err)
	}
	if _, err := c.AddToList(ctx, n.ID, "m2", "rom:3", "m2"); err != nil {
		t.Fatal(err)
	}
	if got := f.ListItems(n.ID); !slices.Equal(got, []string{"m2", "r3"}) {
		t.Fatalf("itens novos: %v", got)
	}
	if err := c.RemoveFromList(ctx, n.ID, "r3"); err != nil {
		t.Fatal(err)
	}
	if n, err = c.RenameList(ctx, n.ID, "Da Nina"); err != nil || n.Name != "Da Nina" {
		t.Fatalf("renomear: %+v %v", n, err)
	}
	if err := c.DeleteList(ctx, n.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := c.List(ctx, n.ID); err == nil {
		t.Fatal("lista apagada")
	}
}
