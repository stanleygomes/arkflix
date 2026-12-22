package subsonic

import (
	"context"
	"fmt"
	"testing"
)

// search3 com count enorme manda dezenas de milhares de ids: passa do
// limite de variáveis do SQLite se não for em lotes.
func TestByIDsBatches(t *testing.T) {
	e := setup(t)
	a := e.h.(*API)
	uid := e.k.AdminUser.ID
	ids := make([]string, 0, 40002)
	ids = append(ids, e.ids.AlbumSolo)
	for i := range 40000 {
		ids = append(ids, fmt.Sprintf("nada-%d", i))
	}
	ids = append(ids, e.ids.Album)
	als, err := a.albumsByIDs(context.Background(), uid, ids)
	if err != nil {
		t.Fatalf("álbuns: %v", err)
	}
	if len(als) != 2 || als[0].ID != e.ids.AlbumSolo || als[1].ID != e.ids.Album {
		t.Fatalf("ordem dos álbuns: %v", als)
	}
	ids[0], ids[len(ids)-1] = e.ids.Artist, e.ids.Artist
	ars, err := a.artistsByIDs(context.Background(), uid, ids[:len(ids)-1])
	if err != nil {
		t.Fatalf("artistas: %v", err)
	}
	if len(ars) != 1 || ars[0].ID != e.ids.Artist {
		t.Fatalf("artistas: %v", ars)
	}
}
