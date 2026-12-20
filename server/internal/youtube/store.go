package youtube

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/store"
)

func init() {
	store.Register(store.Migration{Name: "youtube/001", SQL: `
CREATE TABLE youtube_accounts (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_enc  TEXT NOT NULL,             -- refresh token cifrado (chave do servidor)
  expires_at TEXT NOT NULL DEFAULT '',  -- app do Google em modo de teste: vence em 7 dias
  synced_at  TEXT NOT NULL DEFAULT '',
  error      TEXT NOT NULL DEFAULT ''
);
CREATE TABLE youtube_channels (
  id        TEXT PRIMARY KEY,           -- UC...
  title     TEXT NOT NULL,
  synced_at TEXT NOT NULL DEFAULT '',
  error     TEXT NOT NULL DEFAULT ''
);
CREATE TABLE youtube_subs (             -- inscrições de cada conta
  user_id    TEXT NOT NULL REFERENCES youtube_accounts(user_id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, channel_id)
);
CREATE TABLE youtube_videos (
  id           TEXT PRIMARY KEY,        -- 11 caracteres
  channel_id   TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  search       TEXT NOT NULL,           -- título sem acento, minúsculo
  description  TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,           -- RFC 3339 UTC
  seconds      INTEGER NOT NULL DEFAULT 0,
  views        INTEGER NOT NULL DEFAULT 0,
  short        INTEGER NOT NULL DEFAULT 0,
  detailed     INTEGER NOT NULL DEFAULT 0 -- duração já buscada
);
CREATE INDEX youtube_videos_date ON youtube_videos(published_at);
CREATE INDEX youtube_videos_channel ON youtube_videos(channel_id, published_at);
CREATE TABLE youtube_playlists (
  user_id TEXT NOT NULL REFERENCES youtube_accounts(user_id) ON DELETE CASCADE,
  id      TEXT NOT NULL,
  title   TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE youtube_playlist_items (
  user_id     TEXT NOT NULL,
  playlist_id TEXT NOT NULL,
  video_id    TEXT NOT NULL,
  title       TEXT NOT NULL,
  channel     TEXT NOT NULL DEFAULT '',
  added_at    TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, playlist_id, video_id),
  FOREIGN KEY (user_id, playlist_id) REFERENCES youtube_playlists(user_id, id) ON DELETE CASCADE
);`})
}

// Channel é um canal em que a conta está inscrita.
type Channel struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Videos   int    `json:"videos"`
	SyncedAt string `json:"syncedAt"`
	Error    string `json:"error"`
}

// Video é um vídeo do feed.
type Video struct {
	ID          string `json:"id"`
	ChannelID   string `json:"channelId"`
	Channel     string `json:"channel"`
	Title       string `json:"title"`
	Description string `json:"description"`
	PublishedAt string `json:"publishedAt"`
	Seconds     int    `json:"seconds"`
	Views       int64  `json:"views"`
	Short       bool   `json:"short"`
}

// Playlist é uma playlist da conta.
type Playlist struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Count int    `json:"count"`
}

// Item é um vídeo dentro de uma playlist (pode ser de canal sem inscrição).
type Item struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Channel string `json:"channel"`
	AddedAt string `json:"addedAt"`
}

// Filter é a busca no feed. Short fica fora, a não ser que peça ou filtre o canal.
type Filter struct {
	Channel, Query string
	Days           int
	Shorts         bool
	Limit, Offset  int
}

// Channels lista os canais da conta, em ordem alfabética.
func (s *Service) Channels(ctx context.Context, userID string) ([]Channel, error) {
	rows, err := s.st.DB.QueryContext(ctx, `SELECT c.id, c.title, c.synced_at, c.error,
		(SELECT COUNT(*) FROM youtube_videos v WHERE v.channel_id = c.id)
		FROM youtube_subs s JOIN youtube_channels c ON c.id = s.channel_id
		WHERE s.user_id = ? ORDER BY c.title COLLATE NOCASE`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Channel{}
	for rows.Next() {
		var c Channel
		if err := rows.Scan(&c.ID, &c.Title, &c.SyncedAt, &c.Error, &c.Videos); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// Videos devolve o feed da conta, do mais novo pro mais antigo, e o total.
func (s *Service) Videos(ctx context.Context, userID string, f Filter) ([]Video, int, error) {
	where, args := []string{"s.user_id = ?"}, []any{userID}
	if f.Channel != "" {
		where, args = append(where, "v.channel_id = ?"), append(args, f.Channel)
	} else if !f.Shorts {
		where = append(where, "v.short = 0")
	}
	for w := range strings.FieldsSeq(store.Fold(f.Query)) {
		where, args = append(where, "instr(v.search, ?) > 0"), append(args, w)
	}
	if f.Days > 0 {
		where, args = append(where, "v.published_at >= ?"), append(args, stamp(time.Now().AddDate(0, 0, -f.Days)))
	}
	from := ` FROM youtube_videos v JOIN youtube_subs s ON s.channel_id = v.channel_id
		JOIN youtube_channels c ON c.id = v.channel_id WHERE ` + strings.Join(where, " AND ")
	var total int
	if err := s.st.DB.QueryRowContext(ctx, `SELECT COUNT(*)`+from, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.st.DB.QueryContext(ctx, `SELECT v.id, v.channel_id, c.title, v.title, v.description,
		v.published_at, v.seconds, v.views, v.short`+from+` ORDER BY v.published_at DESC, v.id LIMIT ? OFFSET ?`,
		append(args, f.Limit, f.Offset)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []Video{}
	for rows.Next() {
		var v Video
		if err := rows.Scan(&v.ID, &v.ChannelID, &v.Channel, &v.Title, &v.Description, &v.PublishedAt, &v.Seconds, &v.Views, &v.Short); err != nil {
			return nil, 0, err
		}
		out = append(out, v)
	}
	return out, total, rows.Err()
}

// Playlists lista as playlists da conta.
func (s *Service) Playlists(ctx context.Context, userID string) ([]Playlist, error) {
	rows, err := s.st.DB.QueryContext(ctx, `SELECT p.id, p.title, (SELECT COUNT(*) FROM youtube_playlist_items i
		WHERE i.user_id = p.user_id AND i.playlist_id = p.id)
		FROM youtube_playlists p WHERE p.user_id = ? ORDER BY p.title COLLATE NOCASE`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Playlist{}
	for rows.Next() {
		var p Playlist
		if err := rows.Scan(&p.ID, &p.Title, &p.Count); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// Playlist devolve uma playlist com os itens; store.ErrNotFound se não é da conta.
func (s *Service) Playlist(ctx context.Context, userID, id string) (Playlist, []Item, error) {
	p := Playlist{ID: id}
	err := s.st.DB.QueryRowContext(ctx, `SELECT title FROM youtube_playlists WHERE user_id = ? AND id = ?`, userID, id).Scan(&p.Title)
	if errors.Is(err, sql.ErrNoRows) {
		return p, nil, store.ErrNotFound
	}
	if err != nil {
		return p, nil, err
	}
	rows, err := s.st.DB.QueryContext(ctx, `SELECT video_id, title, channel, added_at FROM youtube_playlist_items
		WHERE user_id = ? AND playlist_id = ? ORDER BY position, added_at`, userID, id)
	if err != nil {
		return p, nil, err
	}
	defer rows.Close()
	items := []Item{}
	for rows.Next() {
		var it Item
		if err := rows.Scan(&it.ID, &it.Title, &it.Channel, &it.AddedAt); err != nil {
			return p, nil, err
		}
		items = append(items, it)
	}
	p.Count = len(items)
	return p, items, rows.Err()
}

// tx roda fn numa transação.
func (s *Service) tx(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := s.st.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

func stamp(t time.Time) string { return t.UTC().Format(time.RFC3339) }
