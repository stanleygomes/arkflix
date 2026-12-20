package youtube_test

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/config"
	"github.com/stanleygomes/arkflix/server/internal/store"
	"github.com/stanleygomes/arkflix/server/internal/youtube"
	"github.com/stanleygomes/arkflix/server/internal/youtube/youtubetest"
)

var ctx = context.Background()

func setup(t *testing.T) (*youtube.Service, *youtubetest.Google, *store.Store, string) {
	t.Helper()
	t.Parallel()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	au := auth.NewWithKey(st, make([]byte, 32))
	u, err := au.CreateUser(ctx, "ana", "senha123", false)
	if err != nil {
		t.Fatal(err)
	}
	g := youtubetest.New(t)
	cfg := &config.Config{YouTubeID: "id", YouTubeSecret: "segredo", YouTubeRedirect: "https://media.example.com/api/v1/youtube/callback"}
	return youtube.NewAt(cfg, st, au, g.URL), g, st, u.ID
}

func ok(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestOffWithoutCredentials(t *testing.T) {
	if youtube.New(&config.Config{YouTubeID: "id"}, nil, nil) != nil {
		t.Fatal("sem segredo devia ficar desligado")
	}
}

func TestVideoID(t *testing.T) {
	for in, want := range map[string]string{
		"dQw4w9WgXcQ":                                        "dQw4w9WgXcQ",
		" https://youtu.be/dQw4w9WgXcQ?si=x ":                "dQw4w9WgXcQ",
		"https://www.youtube.com/watch?list=1&v=dQw4w9WgXcQ": "dQw4w9WgXcQ",
		"https://youtube.com/shorts/dQw4w9WgXcQ":             "dQw4w9WgXcQ",
		"https://example.com/":                               "",
		"https://youtu.be/dQw4w9WgXcQmais":                   "",
	} {
		if got := youtube.VideoID(in); got != want {
			t.Errorf("%q: %q, queria %q", in, got, want)
		}
	}
}

func TestSyncAndFeed(t *testing.T) {
	yt, g, st, user := setup(t)
	ok(t, yt.Connect(ctx, user, youtubetest.Refresh))
	var enc string
	ok(t, st.DB.QueryRow(`SELECT token_enc FROM youtube_accounts`).Scan(&enc))
	if strings.Contains(enc, youtubetest.Refresh) {
		t.Fatal("o login tem de ficar cifrado")
	}
	ok(t, yt.Sync(ctx))

	s, err := yt.Status(ctx, user)
	ok(t, err)
	if !s.Connected || s.Channels != 2 || s.Videos != 3 || s.Error != "" || s.SyncedAt == "" || s.Failing != 0 {
		t.Fatalf("status: %+v", s)
	}
	list := func(f youtube.Filter) string {
		t.Helper()
		f.Limit = 10
		vs, total, err := yt.Videos(ctx, user, f)
		ok(t, err)
		var out []string
		for _, v := range vs {
			out = append(out, strings.TrimRight(v.ID, "_"))
		}
		if total != len(vs) {
			t.Errorf("total %d, vieram %d", total, len(vs))
		}
		return strings.Join(out, " ")
	}
	for want, f := range map[string]youtube.Filter{
		"novo velho":       {},
		"novo curto velho": {Shorts: true},
		"novo curto":       {Channel: "UCa"},
		"novo":             {Days: 7},
		"velho":            {Query: "VIDEO velho"},
	} {
		if got := list(f); got != want {
			t.Errorf("%+v: %q, queria %q", f, got, want)
		}
	}
	if list(youtube.Filter{Query: "edicao video"}) != "novo" {
		t.Error("a busca ignora acento")
	}
	vs, _, _ := yt.Videos(ctx, user, youtube.Filter{Limit: 1})
	if v := vs[0]; v.Title != "Edição de Vídeo & mais" || v.Channel != "Canal À" || v.Seconds != 3723 || v.Views != 1000 || v.Description != "Descrição" {
		t.Errorf("vídeo: %+v", v)
	}

	// de novo: não busca durações que já tem
	ok(t, yt.Sync(ctx))
	g.Set(func(g *youtubetest.Google) {
		if g.Details != 1 {
			t.Errorf("durações pedidas %d vezes", g.Details)
		}
		g.Broken["UCb"] = true
	})

	// um canal fora do ar não derruba os outros nem apaga o que tinha
	if err := yt.Sync(ctx); err == nil || !strings.Contains(err.Error(), "1 de 2") {
		t.Errorf("erro do RSS: %v", err)
	}
	if s, _ = yt.Status(ctx, user); s.Failing != 1 || s.Videos != 3 {
		t.Errorf("com canal fora: %+v", s)
	}

	// login revogado: avisa, mantém o que tinha
	ok(t, yt.Connect(ctx, user, youtubetest.Refresh))
	g.Set(func(g *youtubetest.Google) { g.Revoked = true })
	if err := yt.Sync(ctx); !errors.Is(err, youtube.ErrAuth) {
		t.Errorf("revogado: %v", err)
	}
	if s, _ = yt.Status(ctx, user); s.Error == "" || s.Channels != 2 || s.Videos != 3 {
		t.Errorf("revogado: %+v", s)
	}

	ok(t, yt.Disconnect(ctx, user))
	if s, _ = yt.Status(ctx, user); s.Connected || s.Channels != 0 {
		t.Errorf("desconectado: %+v", s)
	}
}

func TestLogin(t *testing.T) {
	yt, _, _, user := setup(t)
	link, err := yt.LoginURL(user)
	ok(t, err)
	u, _ := url.Parse(link)
	state := u.Query().Get("state")
	if len(state) < 32 || u.Query().Get("redirect_uri") == "" || strings.Contains(link, "segredo") {
		t.Fatalf("link: %s", link)
	}
	if err := yt.Finish(ctx, "outro", youtubetest.Code); !errors.Is(err, youtube.ErrState) {
		t.Errorf("state errado: %v", err)
	}
	ok(t, yt.Finish(ctx, state, youtubetest.Code))
	if err := yt.Finish(ctx, state, youtubetest.Code); !errors.Is(err, youtube.ErrState) {
		t.Errorf("state usado de novo: %v", err)
	}
	if s, _ := yt.Status(ctx, user); !s.Connected || s.ExpiresAt == "" {
		t.Errorf("status: %+v", s)
	}
	if err := yt.Connect(ctx, user, "ruim"); !errors.Is(err, youtube.ErrAuth) {
		t.Errorf("token ruim: %v", err)
	}
}

func TestPlaylists(t *testing.T) {
	yt, g, _, user := setup(t)
	ok(t, yt.Connect(ctx, user, youtubetest.Refresh))
	ok(t, yt.Sync(ctx))
	p, items, err := yt.Playlist(ctx, user, youtubetest.List)
	ok(t, err)
	if p.Title != "Ver depois" || len(items) != 1 || items[0].Channel != "Outro canal" {
		t.Fatalf("playlist: %+v %+v", p, items)
	}
	novo := youtubetest.ID("novo")
	for i, want := range []bool{true, false} {
		added, err := yt.Add(ctx, user, youtubetest.List, novo)
		ok(t, err)
		if added != want {
			t.Errorf("vez %d: %v", i, added)
		}
	}
	ok(t, yt.Remove(ctx, user, youtubetest.List, youtubetest.ID("salvo")))
	g.Set(func(g *youtubetest.Google) {
		if len(g.Saved) != 1 || g.Saved[0] != novo {
			t.Errorf("no YouTube: %v", g.Saved)
		}
	})
	if _, items, _ = yt.Playlist(ctx, user, youtubetest.List); len(items) != 1 || items[0].Title != "Vídeo novo" {
		t.Errorf("depois: %+v", items)
	}
	if err := yt.Remove(ctx, user, youtubetest.List, youtubetest.ID("nada")); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("tirar o que não está: %v", err)
	}
	if _, err := yt.Add(ctx, "outro-usuario", youtubetest.List, novo); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("playlist de outro: %v", err)
	}
}
