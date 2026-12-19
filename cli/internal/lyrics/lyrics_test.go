package lyrics

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestParseTags(t *testing.T) {
	tr := ParseTags([]byte(`{"format":{"duration":"201.6","tags":{"ARTIST":"Banda","title":"Música"}}}`), "x")
	if tr.Artist != "Banda" || tr.Title != "Música" || tr.Duration != 202 {
		t.Errorf("tags: %+v", tr)
	}
	tr = ParseTags([]byte(`{}`), "Artista - Nome")
	if tr.Artist != "Artista" || tr.Title != "Nome" {
		t.Errorf("fallback pelo nome: %+v", tr)
	}
	if LrcPath("a/b.mp3") != "a/b.lrc" || !IsAudio("x.FLAC") {
		t.Error("LrcPath/IsAudio")
	}
}

func TestBest(t *testing.T) {
	items := []Item{{Plain: "texto", Duration: 200}, {Synced: "[00:01] longe", Duration: 300}, {Synced: "[00:01] perto", Duration: 201}}
	if got := Best(items, 200); got != "[00:01] perto" {
		t.Errorf("Best = %q", got)
	}
	if Best(nil, 10) != "" {
		t.Error("sem item, sem letra")
	}
}

func TestFind(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") != "arkflix-cli/test" {
			t.Errorf("User-Agent = %q", r.Header.Get("User-Agent"))
		}
		if r.URL.Path == "/get" {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte(`[{"plainLyrics":"achou"}]`))
	}))
	defer srv.Close()
	c := New("test")
	c.Base = srv.URL
	if got := c.Find(Track{Artist: "A", Title: "B"}); got != "achou" {
		t.Errorf("Find = %q", got)
	}
}
