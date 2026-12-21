package store

import (
	"context"
	"time"
)

// Play é uma linha do log de uso: quem tocou o quê, quando e por qual app.
// Serve pra entender o uso (a ordem em que a fila tocou, o que cada um vê).
type Play struct {
	ID       int64     `json:"id"`
	At       time.Time `json:"at"`
	UserID   string    `json:"userId"`
	User     string    `json:"user"`
	ItemID   string    `json:"itemId"`
	Kind     string    `json:"kind"`
	Library  string    `json:"library"`
	Name     string    `json:"name"`
	Event    string    `json:"event"`
	Position float64   `json:"position"`
	Client   string    `json:"client"`
}

// Eventos do log.
const (
	PlayStart = "start" // começou a tocar
	PlayDone  = "done"  // contou como execução (scrobble)
	PlayStop  = "stop"  // parou (com a posição)
)

// PlaysKeep: o log apaga o que for mais velho que isso.
const PlaysKeep = 365 * 24 * time.Hour

// LogPlay grava um evento. Sem nome, guarda o do item (faixa: "artista — nome").
func (s *Store) LogPlay(ctx context.Context, p Play) error {
	if p.At.IsZero() {
		p.At = time.Now()
	}
	p.ItemID = NormalizeID(p.ItemID)
	if p.Name == "" {
		if it, err := s.Item(ctx, p.ItemID); err == nil && it != nil {
			p.Kind, p.Library, p.Name = it.Kind, it.Library, it.Name
			if it.Artist != "" {
				p.Name = it.Artist + " — " + it.Name
			}
		}
	}
	res, err := s.DB.ExecContext(ctx, `INSERT INTO plays (at, user_id, item_id, kind, library, name, event, position, client)
VALUES (?,?,?,?,?,?,?,?,?)`, p.At.UTC().Format(time.RFC3339Nano), p.UserID, p.ItemID, p.Kind, p.Library, p.Name, p.Event, p.Position, p.Client)
	if err != nil {
		return err
	}
	// limpa de vez em quando, não a cada play
	if id, _ := res.LastInsertId(); id%500 == 0 {
		_, err = s.DB.ExecContext(ctx, `DELETE FROM plays WHERE at < ?`, time.Now().Add(-PlaysKeep).UTC().Format(time.RFC3339Nano))
	}
	return err
}

// PlayFilter: vazio = todos. Limit 0 = 100.
type PlayFilter struct {
	UserID  string
	Library string
	Since   time.Time
	Limit   int
}

// Plays devolve o log, do mais novo pro mais antigo.
func (s *Store) Plays(ctx context.Context, f PlayFilter) ([]Play, error) {
	q := `SELECT p.id, p.at, p.user_id, COALESCE(u.name, ''), p.item_id, p.kind, p.library, p.name, p.event, p.position, p.client
FROM plays p LEFT JOIN users u ON u.id = p.user_id WHERE 1=1`
	var args []any
	if f.UserID != "" {
		q += ` AND p.user_id = ?`
		args = append(args, f.UserID)
	}
	if f.Library != "" {
		q += ` AND p.library = ?`
		args = append(args, f.Library)
	}
	if !f.Since.IsZero() {
		q += ` AND p.at >= ?`
		args = append(args, f.Since.UTC().Format(time.RFC3339Nano))
	}
	if f.Limit <= 0 {
		f.Limit = 100
	}
	q += ` ORDER BY p.at DESC, p.id DESC LIMIT ?`
	args = append(args, f.Limit)
	rows, err := s.DB.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Play{}
	for rows.Next() {
		var p Play
		var at string
		if err := rows.Scan(&p.ID, &at, &p.UserID, &p.User, &p.ItemID, &p.Kind, &p.Library, &p.Name, &p.Event, &p.Position, &p.Client); err != nil {
			return nil, err
		}
		p.At = parseTime(at)
		out = append(out, p)
	}
	return out, rows.Err()
}
