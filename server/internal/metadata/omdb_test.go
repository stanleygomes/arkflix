package metadata

import (
	"github.com/stanleygomes/arkflix/server/internal/store"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const omdbOK = `{"Response":"True","imdbRating":"7.3","Metascore":"83","Ratings":[
{"Source":"Internet Movie Database","Value":"7.3/10"},{"Source":"Rotten Tomatoes","Value":"98%"},
{"Source":"Metacritic","Value":"83/100"}]}`

func omdbServer(t *testing.T, reply func(imdb string) string, hits *atomic.Int32, keys *[]string) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		*keys = append(*keys, r.URL.Query().Get("apikey"))
		w.Write([]byte(reply(r.URL.Query().Get("i"))))
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestCriticsFillAndTTL(t *testing.T) {
	e := newEnv(t, "k")
	e.cfg.OMDBKey = "segredo-omdb"
	var hits atomic.Int32
	var keys []string
	srv := omdbServer(t, func(imdb string) string {
		if imdb == "tt0000011" {
			return omdbOK
		}
		return `{"Response":"False","Error":"Incorrect IMDb ID."}`
	}, &hits, &keys)
	e.f.urls.omdb = srv.URL
	e.f.lim.omdb.every = 0
	e.run()
	mv := e.item(store.KindMovie, "Filme Teste (2020)/Filme Teste (2020).mkv")
	if mv.Extra["imdb_rating"] != 7.3 || mv.Extra["rt_score"] != float64(98) || mv.Extra["metascore"] != float64(83) {
		t.Fatalf("notas: %v", mv.Extra)
	}
	if keys[0] != "segredo-omdb" {
		t.Fatalf("chave não foi: %v", keys)
	}
	n := hits.Load()
	if n == 0 {
		t.Fatal("nenhum pedido")
	}
	e.run()
	e.f.criticsPass(t.Context())
	if hits.Load() != n {
		t.Fatalf("buscou de novo antes de 30 dias: %d -> %d", n, hits.Load())
	}
	e.f.now = func() time.Time { return time.Now().Add(31 * 24 * time.Hour) }
	e.f.criticsPass(t.Context())
	if hits.Load() <= n {
		t.Fatal("devia rever depois de 30 dias")
	}
}

func TestCriticsOffWithoutKey(t *testing.T) {
	e := newEnv(t, "k")
	var hits atomic.Int32
	var keys []string
	e.f.urls.omdb = omdbServer(t, func(string) string { return omdbOK }, &hits, &keys).URL
	e.run()
	e.f.criticsPass(t.Context())
	if hits.Load() != 0 {
		t.Fatal("sem chave não pode chamar o OMDb")
	}
	if _, ok := e.item(store.KindMovie, "Filme Teste (2020)/Filme Teste (2020).mkv").Extra["imdb_rating"]; ok {
		t.Fatal("nota sem chave")
	}
}

func TestCriticsDayLimitStops(t *testing.T) {
	e := newEnv(t, "k")
	e.cfg.OMDBKey = "k2"
	var hits atomic.Int32
	var keys []string
	e.f.urls.omdb = omdbServer(t, func(string) string { return `{"Response":"False","Error":"Request limit reached!"}` }, &hits, &keys).URL
	e.f.lim.omdb.every = 0
	e.run()
	if hits.Load() != 1 {
		t.Fatalf("depois do limite devia parar: %d pedidos", hits.Load())
	}
}

func TestCriticsErrorHidesKey(t *testing.T) {
	e := newEnv(t, "k")
	e.cfg.OMDBKey = "segredo-omdb"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(401) }))
	t.Cleanup(srv.Close)
	e.f.urls.omdb = srv.URL
	e.f.lim.omdb.every = 0
	_, err := e.f.omdbGet(t.Context(), "tt1")
	if err == nil || strings.Contains(err.Error(), "segredo-omdb") {
		t.Fatalf("erro vaza a chave: %v", err)
	}
}

func TestCriticScores(t *testing.T) {
	var r omdbReply
	r.IMDBRating, r.Metascore = "N/A", "N/A"
	if a, b, c := criticScores(&r); a != 0 || b != 0 || c != 0 {
		t.Fatal("N/A devia ser zero")
	}
}
