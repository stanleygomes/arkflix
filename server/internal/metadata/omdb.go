package metadata

import (
	"context"
	"errors"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/library"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Notas da crítica pelo OMDb (só números, nenhum comentário): IMDb (0–10),
// Rotten Tomatoes (%) e Metacritic (0–100). Guardadas em Extra: imdb_rating,
// rt_score, metascore e critics_at (quando buscou). A chave vem de
// --omdb-key / ARKFLIX_SERVER_OMDB_KEY; sem ela nada disso roda.

const (
	criticsTTL   = 30 * 24 * time.Hour // revê a cada ~30 dias, não a cada visita
	omdbDayLimit = 900                 // o plano grátis dá 1.000/dia; sobra folga
)

var errOMDBLimit = errors.New("omdb: limite do dia")

// omdbQuota conta os pedidos do dia (UTC).
type omdbQuota struct {
	mu   sync.Mutex
	day  string
	used int
	full bool // o OMDb já disse que acabou hoje
}

func (q *omdbQuota) take(now time.Time) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	if d := now.UTC().Format("2006-01-02"); d != q.day {
		q.day, q.used, q.full = d, 0, false
	}
	if q.full || q.used >= omdbDayLimit {
		return false
	}
	q.used++
	return true
}

func (q *omdbQuota) exhaust() {
	q.mu.Lock()
	q.full = true
	q.mu.Unlock()
}

type omdbReply struct {
	Response   string `json:"Response"`
	Error      string `json:"Error"`
	IMDBRating string `json:"imdbRating"`
	Metascore  string `json:"Metascore"`
	Ratings    []struct {
		Source string `json:"Source"`
		Value  string `json:"Value"`
	} `json:"Ratings"`
}

// criticScores tira os três números da resposta (0 = não tem).
func criticScores(r *omdbReply) (imdb float64, rt, mc int) {
	imdb, _ = strconv.ParseFloat(strings.TrimSpace(r.IMDBRating), 64)
	mc, _ = strconv.Atoi(strings.TrimSpace(r.Metascore))
	for _, x := range r.Ratings {
		v := strings.TrimSpace(x.Value)
		switch x.Source {
		case "Rotten Tomatoes":
			rt, _ = strconv.Atoi(strings.TrimSuffix(v, "%"))
		case "Metacritic":
			if mc == 0 {
				mc, _ = strconv.Atoi(strings.SplitN(v, "/", 2)[0])
			}
		}
	}
	return
}

// omdbGet pede um título pelo imdb_id. A chave vai na query (o OMDb não
// aceita de outro jeito), então nenhum erro sai com a URL.
func (f *Fetcher) omdbGet(ctx context.Context, imdb string) (*omdbReply, error) {
	key := f.cfg.OMDBKey
	q := url.Values{"i": {imdb}, "apikey": {key}}
	var r omdbReply
	if err := f.http.getJSON(ctx, f.lim.omdb, f.urls.omdb+"/?"+q.Encode(), nil, &r); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if errors.Is(err, errNotFound) {
			return nil, err
		}
		return nil, errors.New("omdb: " + strings.ReplaceAll(err.Error(), key, "***"))
	}
	if r.Response != "True" {
		if strings.Contains(strings.ToLower(r.Error), "limit") {
			return nil, errOMDBLimit
		}
		return nil, errNotFound
	}
	return &r, nil
}

func criticsFresh(it *store.Item, now time.Time) bool {
	return !parse(strAny(it.Extra["critics_at"])).IsZero() && now.Sub(parse(strAny(it.Extra["critics_at"]))) < criticsTTL
}

func strAny(v any) string { s, _ := v.(string); return s }

// critics busca e grava as notas de um filme ou série. Falha só vira log:
// não mexe no "missed" do TMDB. force ignora a janela de 30 dias.
func (f *Fetcher) critics(ctx context.Context, id string, force bool) {
	if f.cfg.OMDBKey == "" {
		return
	}
	it, err := f.st.Item(ctx, id)
	if err != nil || (it.Kind != store.KindMovie && it.Kind != store.KindSeries) {
		return
	}
	imdb := strAny(it.Extra["imdb_id"])
	if imdb == "" || (!force && criticsFresh(it, f.now())) {
		return
	}
	if !f.omdbQuota.take(f.now()) {
		return
	}
	r, err := f.omdbGet(ctx, imdb)
	switch {
	case errors.Is(err, errOMDBLimit):
		f.omdbQuota.exhaust()
		return
	case errors.Is(err, errNotFound):
		r = &omdbReply{} // tentou: não tenta de novo antes de 30 dias
	case err != nil:
		return
	}
	score, rt, mc := criticScores(r)
	m := readMeta(it)
	set := func(k string, v any, ok bool) {
		if ok {
			it.Extra[k] = v
			if !slices.Contains(m.Keys, k) {
				m.Keys = append(m.Keys, k)
			}
			return
		}
		delete(it.Extra, k)
	}
	set("imdb_rating", score, score > 0)
	set("rt_score", rt, rt > 0)
	set("metascore", mc, mc > 0)
	set("critics_at", f.stamp(), true)
	it.Extra[library.MetaKey] = m.toMap()
	if err := f.write(ctx, it); err != nil {
		return
	}
}

// criticsPass completa as notas do acervo todo (filmes e séries com imdb_id
// e notas velhas ou ausentes), até o limite do dia.
func (f *Fetcher) criticsPass(ctx context.Context) {
	if f.cfg.OMDBKey == "" || !f.cfg.Metadata {
		return
	}
	items, err := f.st.Items(ctx, `SELECT `+store.ItemColumns+` FROM items i WHERE i.kind IN ('movie','series') ORDER BY i.kind, i.path`)
	if err != nil {
		return
	}
	for _, it := range items {
		if ctx.Err() != nil {
			return
		}
		if strAny(it.Extra["imdb_id"]) == "" || criticsFresh(it, f.now()) {
			continue
		}
		f.work.Lock()
		f.critics(ctx, it.ID, false)
		f.work.Unlock()
	}
}
