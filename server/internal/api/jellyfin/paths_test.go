package jellyfin

import (
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/testkit"
)

// Os caminhos das bibliotecas em /Library/VirtualFolders são só pro admin;
// quem não é admin recebe a lista sem eles, porque há cliente que chama na
// abertura. O Path dos itens vale pra todos, como no Jellyfin: o Kodi no
// modo nativo toca o arquivo pelo caminho.
func TestPathsOnlyForAdmin(t *testing.T) {
	e := setup(t)
	nina, ninaID := e.login(testkit.User, testkit.UserPass, "aparelho-2")
	as := []string{"Authorization", authHdr("aparelho-2", nina)}
	get := func(path string, out any, hdr ...string) string {
		t.Helper()
		resp, raw := e.req("GET", path, nil, hdr...)
		eq(t, path, resp.StatusCode, 200)
		if out != nil {
			e.call("GET", path, nil, out, hdr...)
		}
		return string(raw)
	}
	movies := e.k.Config.Movies

	var folders []struct {
		Name      string
		Locations []string
	}
	if raw := get("/Library/VirtualFolders", &folders); !strings.Contains(raw, movies) {
		t.Fatalf("admin sem caminho: %s", raw)
	}
	if raw := get("/Library/VirtualFolders", &folders, as...); strings.Contains(raw, movies) || len(folders) == 0 {
		t.Fatalf("nina: %s", raw)
	}
	for _, f := range folders {
		if f.Name == "" || f.Locations == nil {
			t.Fatalf("nina: pasta sem nome ou Locations nulo: %+v", folders)
		}
	}

	var it dtoT
	get("/Users/"+e.userID+"/Items/"+e.ids.MovieBig, &it)
	if !strings.HasPrefix(it.Path, movies) {
		t.Fatalf("admin: Path %q", it.Path)
	}
	get("/Users/"+ninaID+"/Items/"+e.ids.MovieBig, &it, as...)
	if !strings.HasPrefix(it.Path, movies) {
		t.Fatalf("nina: Path do item sumiu: %q", it.Path)
	}
}
