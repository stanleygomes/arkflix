package store

import (
	"context"
	"testing"
	"time"
)

func TestPlaysLogAndFilter(t *testing.T) {
	ctx := context.Background()
	s, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, u := range []string{"ana", "bia"} {
		if _, err := s.DB.Exec(`INSERT INTO users (id, name, pass_hash, pass_enc) VALUES (?, ?, '', '')`, u+"-id", u); err != nil {
			t.Fatal(err)
		}
	}
	track := &Item{ID: ID("track", "/m/a.mp3"), Kind: "track", Library: "music", Path: "/m/a.mp3", Name: "Hurt", Artist: "Johnny Cash"}
	if err := s.UpsertItem(ctx, track); err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-2 * time.Hour)
	for _, p := range []Play{
		{UserID: "ana-id", ItemID: track.ID, Event: PlayStart, Client: "arkflix-music", At: old},
		{UserID: "ana-id", ItemID: track.ID, Event: PlayDone, Client: "arkflix-music"},
		{UserID: "bia-id", ItemID: "sumiu", Event: PlayStart},
	} {
		if err := s.LogPlay(ctx, p); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.Plays(ctx, PlayFilter{})
	if err != nil || len(all) != 3 {
		t.Fatalf("todos: %v %v", all, err)
	}
	if all[2].Name != "Johnny Cash — Hurt" || all[2].Library != "music" || all[2].User != "ana" {
		t.Errorf("nome do item na hora do play: %+v", all[2])
	}
	ana, _ := s.Plays(ctx, PlayFilter{UserID: "ana-id", Since: time.Now().Add(-time.Hour)})
	if len(ana) != 1 || ana[0].Event != PlayDone {
		t.Errorf("filtro por usuário e data: %+v", ana)
	}
	music, _ := s.Plays(ctx, PlayFilter{Library: "music", Limit: 1})
	if len(music) != 1 {
		t.Errorf("filtro por biblioteca e limite: %+v", music)
	}
}
