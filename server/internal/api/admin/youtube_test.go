package admin_test

import (
	"context"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/web"
	"github.com/stanleygomes/arkflix/server/internal/youtube"
	"github.com/stanleygomes/arkflix/server/internal/youtube/youtubetest"
)

type youtubeStatus struct {
	Connected, CanLogin, Running bool
	Channels, Videos             int
}

func TestYouTube(t *testing.T) {
	e := setup(t)
	const base = "/api/v1/youtube"
	var info struct{ Features []string }
	e.must(404, "GET", base, e.admin, nil, nil) // sem credenciais: desligado
	e.must(200, "GET", "/api/v1/info", "", nil, &info)
	if slices.Contains(info.Features, "youtube") {
		t.Error("desligado não se anuncia")
	}

	g := youtubetest.New(t)
	e.k.Config.YouTubeID, e.k.Config.YouTubeSecret = "id", "segredo"
	e.k.Config.YouTubeRedirect = "https://media.example.com" + base + "/callback"
	yt := youtube.NewAt(e.k.Config, e.k.Store, e.k.Auth, g.URL)
	e.k.YouTube = yt
	e.srv = httptest.NewServer(web.New(e.k.Deps))
	t.Cleanup(e.srv.Close)
	e.must(200, "GET", "/api/v1/info", "", nil, &info)
	if !slices.Contains(info.Features, "youtube") {
		t.Error("ligado devia se anunciar")
	}

	// login pelo navegador: a volta do Google não leva token
	e.must(401, "POST", base+"/login", "", nil, nil)
	e.must(409, "POST", base+"/sync", e.admin, nil, nil)
	var link struct{ URL string }
	e.must(200, "POST", base+"/login", e.admin, nil, &link)
	u, _ := url.Parse(link.URL)
	state := u.Query().Get("state")
	if code, _ := e.req("GET", base+"/callback?code=x&state=errado", "", nil, ""); code != 400 {
		t.Errorf("state errado: %d", code)
	}
	// a volta só pergunta, dizendo em que usuário a conta vai entrar; nada é gravado
	code, page := e.req("GET", base+"/callback?code="+youtubetest.Code+"&state="+state, "", nil, "")
	if code != 200 || !strings.Contains(string(page), "Conectar o YouTube?") || !strings.Contains(string(page), `method="post"`) {
		t.Fatalf("volta do login: %d %s", code, page)
	}
	var before youtubeStatus
	e.must(200, "GET", base, e.admin, nil, &before)
	if before.Connected {
		t.Fatal("o GET da volta não pode conectar sozinho")
	}
	form := url.Values{"state": {state}, "code": {youtubetest.Code}}.Encode()
	code, page = e.req("POST", base+"/callback", "", strings.NewReader(form), "application/x-www-form-urlencoded")
	if code != 200 || !strings.Contains(string(page), "conectado") {
		t.Fatalf("confirmação do login: %d %s", code, page)
	}
	if err := yt.Sync(context.Background()); err != nil {
		t.Fatal(err)
	}

	var st youtubeStatus
	e.must(200, "GET", base, e.admin, nil, &st)
	if !st.Connected || !st.CanLogin || st.Channels != 2 || st.Videos != 3 {
		t.Errorf("status: %+v", st)
	}
	var vs struct {
		Total int
		Items []struct{ ID, Title string }
	}
	e.must(200, "GET", base+"/videos?limit=1", e.admin, nil, &vs)
	if vs.Total != 2 || len(vs.Items) != 1 || vs.Items[0].ID != youtubetest.ID("novo") {
		t.Errorf("vídeos: %+v", vs)
	}

	// cada um vê só a conta dele
	e.must(200, "GET", base, e.nina, nil, &st)
	e.must(200, "GET", base+"/videos", e.nina, nil, &vs)
	if st.Connected || vs.Total != 0 {
		t.Errorf("a nina não conectou nada: %+v %+v", st, vs)
	}
	list := base + "/playlists/" + youtubetest.List
	e.must(404, "GET", list, e.nina, nil, nil)
	e.must(404, "POST", list+"/videos", e.nina, map[string]string{"video": youtubetest.ID("novo")}, nil)

	e.must(400, "POST", list+"/videos", e.admin, map[string]string{"video": "https://example.com"}, nil)
	var added struct{ Added bool }
	e.must(200, "POST", list+"/videos", e.admin, map[string]string{"video": "https://youtu.be/" + youtubetest.ID("novo")}, &added)
	if !added.Added {
		t.Error("devia ter salvo")
	}
	e.must(204, "DELETE", list+"/videos/"+youtubetest.ID("novo"), e.admin, nil, nil)

	// token já emitido
	e.must(409, "PUT", base+"/account", e.nina, map[string]string{"refreshToken": "ruim"}, nil)
	e.must(204, "PUT", base+"/account", e.nina, map[string]string{"refreshToken": youtubetest.Refresh}, nil)
	e.must(204, "DELETE", base+"/account", e.admin, nil, nil)
	e.must(404, "GET", list, e.admin, nil, nil)
}
