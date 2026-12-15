package admin_test

import (
	"net/http"
	"strings"
	"testing"
)

type castT struct {
	Token       string `json:"token"`
	Mode        string `json:"mode"`
	ContentType string `json:"contentType"`
	MediaPath   string `json:"mediaPath"`
	PosterPath  string `json:"posterPath"`
	Title       string `json:"title"`
	Subtitle    string `json:"subtitle"`
	Subtitles   []struct {
		Index int    `json:"index"`
		Path  string `json:"path"`
	} `json:"subtitles"`
}

func TestCastToken(t *testing.T) {
	e := setup(t)
	var c castT
	e.must(200, "POST", "/api/v1/items/"+e.ids.MovieBig+"/cast", e.nina, nil, &c)
	if !strings.HasPrefix(c.Token, "cast_") || c.Mode == "" || c.ContentType == "" || !strings.Contains(c.MediaPath, "/Videos/"+e.ids.MovieBig+"/") ||
		!strings.Contains(c.MediaPath, "api_key="+c.Token) || strings.Contains(c.MediaPath, e.nina) || !strings.Contains(c.PosterPath, "api_key="+c.Token) {
		t.Fatalf("link: %+v", c)
	}
	// episódio: título da série e T/E
	var ep castT
	e.must(200, "POST", "/api/v1/items/"+e.ids.Ep2+"/cast", e.nina, nil, &ep)
	if ep.Title != "Série de Teste" || !strings.Contains(ep.Subtitle, "T1 E2") {
		t.Fatalf("episódio: %+v", ep)
	}
	// música, série e sem login não geram link
	e.must(400, "POST", "/api/v1/items/"+e.ids.TrackBip+"/cast", e.nina, nil, nil)
	e.must(401, "POST", "/api/v1/items/"+e.ids.MovieBig+"/cast", "", nil, nil)

	get := func(path, origin string) *http.Response {
		r, _ := http.NewRequest("GET", e.srv.URL+"/cinema"+path, nil)
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		res, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	// o que o token abre: o stream daquele item (qualquer origem, como o receptor)
	res := get(strings.SplitN(c.MediaPath, "&PlaySessionId", 1)[0], "https://www.gstatic.com")
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		t.Fatalf("stream do item: %d", res.StatusCode)
	}
	if res.Header.Get("Access-Control-Allow-Origin") == "" {
		t.Fatal("o receptor precisa de CORS")
	}
	if res := get(c.PosterPath, ""); res.StatusCode == http.StatusUnauthorized {
		t.Fatalf("capa do item: %d", res.StatusCode)
	}
	// o que NÃO abre: outro item, sessões, usuário, escrita e as outras APIs
	other := "/Videos/" + e.ids.MoviePixel + "/stream?static=true&api_key=" + c.Token
	if res := get(other, ""); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("outro item: %d", res.StatusCode)
	}
	for _, p := range []string{"/Users/Me", "/Sessions", "/Items?api_key=" + c.Token, "/Users/" + e.k.PlainUser.ID + "/Items?api_key=" + c.Token} {
		if !strings.Contains(p, "api_key=") {
			p += "?api_key=" + c.Token
		}
		if res := get(p, ""); res.StatusCode != http.StatusUnauthorized {
			t.Fatalf("%s: %d", p, res.StatusCode)
		}
	}
	e.must(401, "GET", "/api/v1/me", "Bearer "+c.Token, nil, nil)
	e.must(401, "POST", "/api/v1/items/"+e.ids.MovieBig+"/cast", "Bearer "+c.Token, nil, nil)
}

func TestCastLog(t *testing.T) {
	e := setup(t)
	ev := map[string]any{"event": "load-failed", "itemId": e.ids.MovieBig,
		"data": map[string]any{"code": "session_error", "mediaPath": "/Videos/x/stream?api_key=cast_abc&static=true"}}
	e.must(204, "POST", "/api/v1/cast/log", e.nina, ev, nil)
	e.must(401, "POST", "/api/v1/cast/log", "", ev, nil)
}
