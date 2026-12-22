package store

import (
	"context"
	"testing"
	"time"
)

// Na mesma segundo, o horário redondo ("...:00Z") não pode ficar depois do
// fracionado ("...:00.5Z"), nem ".5" depois de ".51": a ordem do texto
// gravado tem de ser a do tempo.
func TestPlaysSameSecondOrder(t *testing.T) {
	ctx := context.Background()
	s, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if _, err := s.DB.Exec(`INSERT INTO users (id, name, pass_hash, pass_enc) VALUES ('u', 'ana', '', '')`); err != nil {
		t.Fatal(err)
	}
	base := time.Date(2026, 3, 1, 10, 0, 0, 0, time.UTC)
	// grava fora de ordem: o id não pode salvar o teste
	for _, d := range []time.Duration{510 * time.Millisecond, 0, 500 * time.Millisecond} {
		if err := s.LogPlay(ctx, Play{UserID: "u", ItemID: "x", Name: d.String(), Event: PlayStart, At: base.Add(d)}); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.Plays(ctx, PlayFilter{})
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, p := range all {
		got = append(got, p.Name)
	}
	if len(got) != 3 || got[0] != "510ms" || got[1] != "500ms" || got[2] != "0s" {
		t.Errorf("ordem do mais novo pro mais antigo: %v", got)
	}
	since, _ := s.Plays(ctx, PlayFilter{Since: base.Add(time.Millisecond)})
	if len(since) != 2 {
		t.Errorf("Since pega só os depois do redondo: %+v", since)
	}
}

// Banco antigo (RFC3339Nano sem zeros e CURRENT_TIMESTAMP) é normalizado na
// migração, então a ordem também vale pras linhas que já existiam.
func TestStampMigrationNormalizesOldRows(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(`INSERT INTO users (id, name, pass_hash, pass_enc, created_at) VALUES ('u', 'ana', '', '', '2026-03-01 10:00:00')`); err != nil {
		t.Fatal(err)
	}
	for i, at := range []string{"2026-03-01T10:00:00.51Z", "2026-03-01T10:00:00Z", "2026-03-01T10:00:00.5Z", "2026-03-01T10:00:00.123456789Z"} {
		if _, err := s.DB.Exec(`INSERT INTO plays (at, user_id, item_id, name, event) VALUES (?, 'u', 'x', ?, 'start')`, at, i); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.DB.Exec(`DELETE FROM migrations WHERE name = 'core/003-stamps'`); err != nil {
		t.Fatal(err)
	}
	s.Close()
	if s, err = Open(dir); err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	all, err := s.Plays(ctx, PlayFilter{})
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, p := range all {
		got = append(got, p.Name)
	}
	if len(got) != 4 || got[0] != "0" || got[1] != "2" || got[2] != "3" || got[3] != "1" {
		t.Errorf("ordem depois da migração: %v", got)
	}
	var at, created string
	s.DB.QueryRow(`SELECT at FROM plays WHERE name = '2'`).Scan(&at)
	s.DB.QueryRow(`SELECT created_at FROM users`).Scan(&created)
	if at != "2026-03-01T10:00:00.500000000Z" || created != "2026-03-01T10:00:00.000000000Z" {
		t.Errorf("formato fixo: at=%q created=%q", at, created)
	}
}

func TestStampFixedWidth(t *testing.T) {
	a := Stamp(time.Date(2026, 3, 1, 10, 0, 0, 0, time.FixedZone("x", -3*3600)))
	if a != "2026-03-01T13:00:00.000000000Z" {
		t.Errorf("Stamp = %q", a)
	}
	if !parseTime(a).Equal(time.Date(2026, 3, 1, 13, 0, 0, 0, time.UTC)) {
		t.Errorf("parseTime(%q) não volta", a)
	}
}
