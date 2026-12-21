// Package youtube traz os canais do YouTube de cada usuário, sem algoritmo:
// as inscrições e as playlists vêm da API (com o login da conta) e os vídeos
// novos, do RSS de cada canal (sem login e sem cota). O vídeo toca no player
// do YouTube; nada é baixado.
package youtube

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/config"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

const (
	syncEvery    = 3 * time.Hour
	stateTTL     = 10 * time.Minute
	keepDays     = 30 // vídeo mais velho sai...
	keepChannel  = 15 // ...mas cada canal guarda os últimos 15
	maxPlaylists = 50
)

// Erros que viram resposta da API.
var (
	ErrNotConnected = errors.New("conta do YouTube não conectada")
	ErrState        = errors.New("pedido de login vencido: comece de novo")
	ErrNoRedirect   = errors.New("falta --youtube-redirect no servidor")
)

type access struct {
	token string
	until time.Time
}

type pending struct {
	userID string
	until  time.Time
}

// Service guarda as contas e sincroniza.
type Service struct {
	st                               *store.Store
	au                               *auth.Auth
	clientID, clientSecret, redirect string
	http                             *http.Client
	to                               endpoints
	retry                            time.Duration
	wake                             chan struct{}

	mu      sync.Mutex
	tokens  map[string]access  // access token por usuário
	states  map[string]pending // logins começados
	running bool

	syncing sync.Mutex // uma sincronização por vez
}

// New devolve nil sem as credenciais do Google: a parte do YouTube fica desligada.
func New(cfg *config.Config, st *store.Store, au *auth.Auth) *Service {
	if cfg.YouTubeID == "" || cfg.YouTubeSecret == "" {
		return nil
	}
	return &Service{
		st: st, au: au, clientID: cfg.YouTubeID, clientSecret: cfg.YouTubeSecret, redirect: cfg.YouTubeRedirect,
		http: &http.Client{Timeout: 30 * time.Second}, to: google, retry: 2 * time.Second,
		wake: make(chan struct{}, 1), tokens: map[string]access{}, states: map[string]pending{},
	}
}

// NewAt é pra testes: o Google de mentira mora em base.
func NewAt(cfg *config.Config, st *store.Store, au *auth.Auth, base string) *Service {
	s := New(cfg, st, au)
	s.to = endpoints{auth: base + "/auth", token: base + "/token", api: base + "/api", rss: base + "/rss"}
	s.retry = time.Millisecond
	return s
}

// Run sincroniza ao subir (se já passou da hora), a cada 3 horas e quando pedirem.
func (s *Service) Run(ctx context.Context) {
	var last sql.NullString
	s.st.DB.QueryRowContext(ctx, `SELECT MIN(synced_at) FROM youtube_accounts`).Scan(&last)
	at, _ := time.Parse(time.RFC3339, last.String)
	t := time.NewTimer(max(0, time.Until(at.Add(syncEvery))))
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		case <-s.wake:
		}
		if err := s.Sync(ctx); err != nil {
			slog.Warn("youtube", "err", err)
		}
		t.Reset(syncEvery)
	}
}

// Trigger pede uma sincronização já (pedidos juntos viram um só).
func (s *Service) Trigger() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// ---------- conta ----------

// Status é o estado da conta do usuário.
type Status struct {
	Connected bool   `json:"connected"`
	CanLogin  bool   `json:"canLogin"` // tem endereço de volta configurado
	Running   bool   `json:"running"`
	SyncedAt  string `json:"syncedAt"`
	ExpiresAt string `json:"expiresAt"`
	Error     string `json:"error"`
	Channels  int    `json:"channels"`
	Failing   int    `json:"failing"` // canais cujo último RSS falhou
	Videos    int    `json:"videos"`
}

// Status lê o estado da conta.
func (s *Service) Status(ctx context.Context, userID string) (Status, error) {
	s.mu.Lock()
	out := Status{CanLogin: s.redirect != "", Running: s.running || len(s.wake) > 0}
	s.mu.Unlock()
	err := s.st.DB.QueryRowContext(ctx, `SELECT a.synced_at, a.expires_at, a.error,
		(SELECT COUNT(*) FROM youtube_subs WHERE user_id = a.user_id),
		(SELECT COUNT(*) FROM youtube_subs s JOIN youtube_channels c ON c.id = s.channel_id WHERE s.user_id = a.user_id AND c.error <> ''),
		(SELECT COUNT(*) FROM youtube_subs s JOIN youtube_videos v ON v.channel_id = s.channel_id WHERE s.user_id = a.user_id)
		FROM youtube_accounts a WHERE a.user_id = ?`, userID).
		Scan(&out.SyncedAt, &out.ExpiresAt, &out.Error, &out.Channels, &out.Failing, &out.Videos)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	out.Connected = err == nil
	return out, err
}

// LoginURL começa o login: o link do Google, amarrado a este usuário por 10 minutos.
func (s *Service) LoginURL(userID string) (string, error) {
	if s.redirect == "" {
		return "", ErrNoRedirect
	}
	state, now := auth.RandomHex(24), time.Now()
	s.mu.Lock()
	for k, p := range s.states {
		if now.After(p.until) || p.userID == userID {
			delete(s.states, k)
		}
	}
	s.states[state] = pending{userID, now.Add(stateTTL)}
	s.mu.Unlock()
	return s.to.auth + "?" + url.Values{
		"client_id": {s.clientID}, "redirect_uri": {s.redirect}, "response_type": {"code"},
		"scope": {scope}, "access_type": {"offline"}, "prompt": {"consent"}, "state": {state},
	}.Encode(), nil
}

// PendingUser diz de que usuário é um login em andamento, sem gastar o state.
func (s *Service) PendingUser(state string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.states[state]
	if !ok || time.Now().After(p.until) {
		return "", false
	}
	return p.userID, true
}

// Finish recebe a volta do Google. O state vale uma vez só.
func (s *Service) Finish(ctx context.Context, state, code string) error {
	s.mu.Lock()
	p, ok := s.states[state]
	delete(s.states, state)
	s.mu.Unlock()
	if !ok || code == "" || time.Now().After(p.until) {
		return ErrState
	}
	g, err := s.grant(ctx, url.Values{"grant_type": {"authorization_code"}, "code": {code}, "redirect_uri": {s.redirect}})
	if err != nil {
		return err
	}
	if g.Refresh == "" {
		return errors.New("o Google não mandou o login permanente: comece de novo")
	}
	return s.save(ctx, p.userID, g.Refresh, g)
}

// Connect guarda um refresh token que já existe, emitido pro mesmo app do Google.
func (s *Service) Connect(ctx context.Context, userID, refresh string) error {
	g, err := s.grant(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}})
	if err != nil {
		return err
	}
	return s.save(ctx, userID, refresh, g)
}

func (s *Service) save(ctx context.Context, userID, refresh string, g grant) error {
	enc, err := s.au.Seal(refresh)
	if err != nil {
		return err
	}
	expires := ""
	if g.RefreshExpires > 0 {
		expires = stamp(time.Now().Add(time.Duration(g.RefreshExpires) * time.Second))
	}
	if _, err := s.st.DB.ExecContext(ctx, `INSERT INTO youtube_accounts (user_id, token_enc, expires_at) VALUES (?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET token_enc = excluded.token_enc, expires_at = excluded.expires_at, error = ''`,
		userID, enc, expires); err != nil {
		return err
	}
	s.remember(userID, g)
	s.Trigger()
	return nil
}

// Disconnect esquece a conta (o acesso no Google se revoga em myaccount.google.com).
func (s *Service) Disconnect(ctx context.Context, userID string) error {
	s.forget(userID)
	_, err := s.st.DB.ExecContext(ctx, `DELETE FROM youtube_accounts WHERE user_id = ?`, userID)
	return err
}

func (s *Service) remember(userID string, g grant) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.tokens[userID] = access{g.Access, time.Now().Add(time.Duration(g.ExpiresIn)*time.Second - time.Minute)}
}

func (s *Service) forget(userID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.tokens, userID)
}

// access devolve o access token da conta, renovado se venceu.
func (s *Service) access(ctx context.Context, userID string) (string, error) {
	s.mu.Lock()
	t := s.tokens[userID]
	s.mu.Unlock()
	if t.token != "" && time.Now().Before(t.until) {
		return t.token, nil
	}
	var enc string
	err := s.st.DB.QueryRowContext(ctx, `SELECT token_enc FROM youtube_accounts WHERE user_id = ?`, userID).Scan(&enc)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotConnected
	}
	if err != nil {
		return "", err
	}
	refresh, err := s.au.Open(enc)
	if err != nil {
		return "", ErrAuth
	}
	g, err := s.grant(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}})
	if err != nil {
		return "", err
	}
	s.remember(userID, g)
	return g.Access, nil
}

// ---------- playlists: mudam a conta de verdade no YouTube ----------

// Add põe o vídeo na playlist; false se já estava.
func (s *Service) Add(ctx context.Context, userID, playlistID, video string) (bool, error) {
	_, items, err := s.Playlist(ctx, userID, playlistID)
	if err != nil {
		return false, err
	}
	for _, it := range items {
		if it.ID == video {
			return false, nil
		}
	}
	var made resource
	err = s.call(ctx, userID, http.MethodPost, "playlistItems", url.Values{"part": {"snippet"}}, map[string]any{
		"snippet": map[string]any{"playlistId": playlistID, "resourceId": map[string]string{"kind": "youtube#video", "videoId": video}},
	}, &made)
	if err != nil {
		return false, err
	}
	_, err = s.st.DB.ExecContext(ctx, `INSERT INTO youtube_playlist_items (user_id, playlist_id, video_id, title, channel, added_at, position)
		VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
		userID, playlistID, video, made.Snippet.Title, made.Snippet.Owner, stamp(time.Now()), len(items))
	return true, err
}

// Remove tira o vídeo da playlist; store.ErrNotFound se não está nela.
func (s *Service) Remove(ctx context.Context, userID, playlistID, video string) error {
	if _, _, err := s.Playlist(ctx, userID, playlistID); err != nil {
		return err
	}
	found, err := s.pages(ctx, userID, "playlistItems", url.Values{"part": {"snippet"}, "playlistId": {playlistID}, "videoId": {video}}, 1)
	if err != nil {
		return err
	}
	for _, it := range found {
		if err := s.call(ctx, userID, http.MethodDelete, "playlistItems", url.Values{"id": {it.ID}}, nil, nil); err != nil {
			return err
		}
	}
	res, err := s.st.DB.ExecContext(ctx, `DELETE FROM youtube_playlist_items WHERE user_id = ? AND playlist_id = ? AND video_id = ?`, userID, playlistID, video)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 && len(found) == 0 {
		return store.ErrNotFound
	}
	return nil
}

// ---------- sincronização ----------

// Sync atualiza todas as contas e o feed dos canais. O erro de cada conta e de
// cada canal fica no banco; aqui volta o resumo do que falhou.
func (s *Service) Sync(ctx context.Context) error {
	s.syncing.Lock()
	defer s.syncing.Unlock()
	s.setRunning(true)
	defer s.setRunning(false)

	users, err := s.column(ctx, `SELECT user_id FROM youtube_accounts ORDER BY user_id`)
	if err != nil || len(users) == 0 {
		return err
	}
	var errs []error
	reader := "" // a conta que paga a cota das durações
	for _, u := range users {
		err := s.syncAccount(ctx, u)
		msg := ""
		if err != nil {
			msg = err.Error()
			errs = append(errs, err)
		} else {
			reader = u
		}
		if _, err := s.st.DB.ExecContext(ctx, `UPDATE youtube_accounts SET synced_at = ?, error = ? WHERE user_id = ?`, stamp(time.Now()), msg, u); err != nil {
			return err
		}
	}
	// os vídeos continuam chegando mesmo com o login vencido
	channels, err := s.column(ctx, `SELECT DISTINCT channel_id FROM youtube_subs ORDER BY channel_id`)
	if err != nil {
		return err
	}
	failed := 0
	for _, ch := range channels {
		videos, err := s.feed(ctx, ch)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err == nil {
			err = s.saveVideos(ctx, videos)
		}
		if err != nil {
			failed++
			s.st.DB.ExecContext(ctx, `UPDATE youtube_channels SET error = ? WHERE id = ?`, err.Error(), ch)
			continue
		}
		if _, err := s.st.DB.ExecContext(ctx, `UPDATE youtube_channels SET synced_at = ?, error = '' WHERE id = ?`, stamp(time.Now()), ch); err != nil {
			return err
		}
	}
	if failed > 0 {
		errs = append(errs, fmt.Errorf("%d de %d canais sem RSS", failed, len(channels)))
	}
	if reader != "" {
		if err := s.fillDetails(ctx, reader); err != nil {
			errs = append(errs, err)
		}
	}
	if err := s.prune(ctx); err != nil {
		errs = append(errs, err)
	}
	return errors.Join(errs...)
}

func (s *Service) setRunning(v bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.running = v
}

func (s *Service) column(ctx context.Context, query string) ([]string, error) {
	rows, err := s.st.DB.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// syncAccount troca as inscrições e as playlists da conta pelas de agora. Só
// grava com tudo lido: uma falha no meio mantém o que já tinha.
func (s *Service) syncAccount(ctx context.Context, userID string) error {
	subs, err := s.pages(ctx, userID, "subscriptions", url.Values{"part": {"snippet"}, "mine": {"true"}}, 40)
	if err != nil {
		return err
	}
	lists, err := s.pages(ctx, userID, "playlists", url.Values{"part": {"snippet"}, "mine": {"true"}}, 1)
	if err != nil {
		return err
	}
	lists = lists[:min(len(lists), maxPlaylists)]
	items := make([][]resource, len(lists))
	for i, p := range lists {
		if items[i], err = s.pages(ctx, userID, "playlistItems", url.Values{"part": {"snippet"}, "playlistId": {p.ID}}, 4); err != nil {
			return err
		}
	}
	return s.tx(ctx, func(tx *sql.Tx) error {
		run := func(q string, args ...any) {
			if err == nil {
				_, err = tx.ExecContext(ctx, q, args...)
			}
		}
		run(`DELETE FROM youtube_subs WHERE user_id = ?`, userID)
		for _, c := range subs {
			id := c.Snippet.ResourceID.ChannelID
			run(`INSERT INTO youtube_channels (id, title) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET title = excluded.title`, id, c.Snippet.Title)
			run(`INSERT INTO youtube_subs (user_id, channel_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, userID, id)
		}
		run(`DELETE FROM youtube_playlists WHERE user_id = ?`, userID)
		for i, p := range lists {
			run(`INSERT INTO youtube_playlists (user_id, id, title) VALUES (?, ?, ?)`, userID, p.ID, p.Snippet.Title)
			for n, it := range items[i] {
				sn := it.Snippet
				// apagado ou privado não tem dono
				if sn.Owner == "" || !videoID.MatchString(sn.ResourceID.VideoID) {
					continue
				}
				run(`INSERT INTO youtube_playlist_items (user_id, playlist_id, video_id, title, channel, added_at, position)
					VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`, userID, p.ID, sn.ResourceID.VideoID, sn.Title, sn.Owner, sn.PublishedAt, n)
			}
		}
		return err
	})
}

func (s *Service) saveVideos(ctx context.Context, videos []Video) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		for _, v := range videos {
			if _, err := tx.ExecContext(ctx, `INSERT INTO youtube_videos (id, channel_id, title, search, description, published_at, views, short)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (id) DO UPDATE SET title = excluded.title, search = excluded.search, views = excluded.views`,
				v.ID, v.ChannelID, v.Title, store.Fold(v.Title), v.Description, v.PublishedAt, v.Views, v.Short); err != nil {
				return err
			}
		}
		return nil
	})
}

// fillDetails busca a duração do que ainda não tem (1 unidade de cota a cada
// 50). Ao vivo só ganha duração quando acaba: insiste por 3 dias.
func (s *Service) fillDetails(ctx context.Context, userID string) error {
	ids, err := s.column(ctx, `SELECT id FROM youtube_videos WHERE detailed = 0 ORDER BY published_at DESC LIMIT 1000`)
	if err != nil {
		return err
	}
	giveUp := stamp(time.Now().AddDate(0, 0, -3))
	for batch := range slices.Chunk(ids, 50) {
		var page struct {
			Items []resource `json:"items"`
		}
		q := url.Values{"part": {"contentDetails,statistics"}, "id": {strings.Join(batch, ",")}}
		if err := s.call(ctx, userID, http.MethodGet, "videos", q, nil, &page); err != nil {
			return err
		}
		for _, v := range page.Items {
			secs := seconds(v.Details.Duration)
			views, _ := strconv.ParseInt(v.Statistics.Views, 10, 64)
			if _, err := s.st.DB.ExecContext(ctx, `UPDATE youtube_videos SET seconds = ?, views = MAX(views, ?), detailed = ? WHERE id = ?`,
				secs, views, secs > 0, v.ID); err != nil {
				return err
			}
		}
	}
	_, err = s.st.DB.ExecContext(ctx, `UPDATE youtube_videos SET detailed = 1 WHERE detailed = 0 AND published_at < ?`, giveUp)
	return err
}

// prune tira canal sem inscrito e vídeo velho.
func (s *Service) prune(ctx context.Context) error {
	if _, err := s.st.DB.ExecContext(ctx, `DELETE FROM youtube_channels WHERE id NOT IN (SELECT channel_id FROM youtube_subs)`); err != nil {
		return err
	}
	_, err := s.st.DB.ExecContext(ctx, `DELETE FROM youtube_videos WHERE published_at < ? AND id NOT IN (
		SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY channel_id ORDER BY published_at DESC) n FROM youtube_videos) WHERE n <= ?)`,
		stamp(time.Now().AddDate(0, 0, -keepDays)), keepChannel)
	return err
}
