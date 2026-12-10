package core_test

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/core"
	"github.com/stanleygomes/arkflix/desktop/internal/fixture"
	"github.com/stanleygomes/arkflix/desktop/internal/meta"
	"github.com/stanleygomes/arkflix/desktop/internal/profiles"
)

// arkSetup liga o perfil principal (Jellyfin) e o app (RomM) num arkflix-server falso.
func arkSetup(t *testing.T) (harness, *fixture.FakeArkServer) {
	t.Helper()
	h := setup(t)
	fake := fixture.NewFakeArkServer()
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	if info := h.svc.ArkServer(); info.Found {
		t.Fatalf("sem conta não há servidor: %+v", info)
	}
	if _, err := h.svc.ConnectWatch(profiles.Main, srv.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.ConnectRemote(srv.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	if ev := h.rec.waitTask(t, "remote"); ev.State != "done" {
		t.Fatalf("catálogo: %+v", ev)
	}
	return h, fake
}

func TestArkDetect(t *testing.T) {
	h, fake := arkSetup(t)
	info := h.svc.ArkServer()
	if !info.Found || !info.Lists || !info.Videos || !info.Games || info.Source != "jellyfin" || info.User != "stanley" || info.Name != "arkflix de Teste" {
		t.Fatalf("detecção: %+v", info)
	}
	// usuário deixou de ser admin: o servidor segue ligado, as listas também
	fake.Ark.SetAdmin(false)
	if info := h.svc.ArkServer(); info.Admin || !info.Lists {
		t.Fatalf("comum: %+v", info)
	}
}

func TestArkLists(t *testing.T) {
	h, fake := arkSetup(t)
	lists, err := h.svc.ArkLists()
	if err != nil || len(lists) != 1 {
		t.Fatalf("listas: %+v %v", lists, err)
	}
	l := lists[0]
	smw, dkc := h.game(t, "Super Mario World"), h.game(t, "Donkey Kong Country")
	if len(l.Videos) != 2 || l.Videos[1].Type != "Series" || !slices.Equal(l.Games, []string{dkc.ID, smw.ID}) {
		t.Fatalf("itens: %+v", l)
	}
	// a capa vem pelo proxy, com o token no cabeçalho
	poster := l.Videos[0].Poster
	if !strings.Contains(poster, "/api/v1/items/m1/image?maxWidth=") || strings.Contains(poster, "tok-stanley") {
		t.Fatalf("capa: %s", poster)
	}
	resp, err := http.Get(poster)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !strings.HasPrefix(string(body), "\x89PNG") {
		t.Fatalf("capa pelo proxy: %d", resp.StatusCode)
	}
	base := poster[:strings.Index(poster, "/api/v1/")]
	for _, p := range []string{"/api/v1/users", "/api/v1/items/m1/hide", "/api/v1/items/../users/image"} {
		if r, err := http.Get(base + p); err == nil {
			r.Body.Close()
			if r.StatusCode != http.StatusNotFound {
				t.Fatalf("proxy deixou passar %s: %d", p, r.StatusCode)
			}
		}
	}

	marks, err := h.svc.ArkListsFor("watch", "m2")
	if err != nil || len(marks) != 1 || marks[0].Has {
		t.Fatalf("m2 fora: %+v %v", marks, err)
	}
	if err := h.svc.ArkSetInList(l.ID, "watch", "m2", true); err != nil {
		t.Fatal(err)
	}
	if marks, _ = h.svc.ArkListsFor("watch", "m2"); !marks[0].Has {
		t.Fatal("m2 entrou")
	}
	if marks, _ = h.svc.ArkListsFor("game", smw.ID); !marks[0].Has {
		t.Fatal("Super Mario World está na lista")
	}
	if err := h.svc.ArkSetInList(l.ID, "game", smw.ID, false); err != nil {
		t.Fatal(err)
	}
	if got := fake.Ark.ListItems(l.ID); !slices.Equal(got, []string{"m1", "s1", "r1", "t1", "m2"}) {
		t.Fatalf("depois: %v", got)
	}
	n, err := h.svc.ArkCreateList("  Pra Nina ")
	if err != nil || n.Name != "Pra Nina" {
		t.Fatalf("criar: %+v %v", n, err)
	}
	if err := h.svc.ArkSetInList(n.ID, "game", smw.ID, true); err != nil {
		t.Fatal(err)
	}
	if n, err = h.svc.ArkRenameList(n.ID, "Da Nina"); err != nil || n.Name != "Da Nina" {
		t.Fatalf("renomear: %+v %v", n, err)
	}
	if got, err := h.svc.ArkList(n.ID); err != nil || !slices.Equal(got.Games, []string{smw.ID}) {
		t.Fatalf("lista nova: %+v %v", got, err)
	}

	// infantil: vê as listas (só os jogos liberados), não mexe nem administra
	if _, err := h.svc.SaveMeta(smw.ID, meta.Override{KidsOK: true}); err != nil {
		t.Fatal(err)
	}
	kid, _ := h.svc.CreateProfile("Nina", "cat", profiles.Colors[2])
	h.svc.SetProfileKids(kid.ID, true)
	if _, err := h.svc.SelectProfile(kid.ID, ""); err != nil {
		t.Fatal(err)
	}
	info := h.svc.ArkServer()
	if !info.Found || info.Admin || info.Source != "romm" || info.Videos {
		t.Fatalf("infantil: %+v", info)
	}
	got, err := h.svc.ArkList(n.ID)
	if err != nil || !slices.Equal(got.Games, []string{smw.ID}) || len(got.Videos) != 0 {
		t.Fatalf("lista no infantil: %+v %v", got, err)
	}
	if got, _ := h.svc.ArkList(l.ID); len(got.Games) != 0 {
		t.Fatalf("jogo não liberado some: %+v", got)
	}
	for name, err := range map[string]error{
		"criar":  second(h.svc.ArkCreateList("x")),
		"pôr":    h.svc.ArkSetInList(n.ID, "game", smw.ID, false),
		"apagar": h.svc.ArkDeleteList(n.ID),
	} {
		if !errors.Is(err, core.ErrKids) {
			t.Fatalf("%s no infantil: %v", name, err)
		}
	}
}

func second[T any](_ T, err error) error { return err }

// Raiz de um arkflix-server (sem /games, /cinema, /music): o app acha o
// prefixo e guarda o endereço já com ele; sem servidor ali, erro honesto.
func TestRaizDoArkServerGanhaOPrefixo(t *testing.T) {
	h := setup(t)
	srv := httptest.NewServer(fixture.NewFakeArkServer())
	t.Cleanup(srv.Close)
	w, err := h.svc.ConnectWatch(profiles.Main, srv.URL, "stanley", "senha123")
	if err != nil || !strings.HasSuffix(w.Base, "/cinema") {
		t.Fatalf("cinema: %+v %v", w, err)
	}
	r, err := h.svc.ConnectRemote(srv.URL, "stanley", "senha123")
	if err != nil || !strings.HasSuffix(r.Base, "/games") {
		t.Fatalf("games: %+v %v", r, err)
	}
	m, err := h.svc.ConnectMusic(profiles.Main, srv.URL, "stanley", "senha123", "")
	if err != nil || !strings.HasSuffix(m.Base, "/music") {
		t.Fatalf("music: %+v %v", m, err)
	}
	// endereço que já leva o serviço não duplica
	if w, err = h.svc.ConnectWatch(profiles.Main, srv.URL+"/cinema", "stanley", "senha123"); err != nil || strings.HasSuffix(w.Base, "/cinema/cinema") {
		t.Fatalf("duplicou: %+v %v", w, err)
	}

	empty := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(empty.Close)
	for name, call := range map[string]func() error{
		"games":  func() error { _, err := h.svc.ConnectRemote(empty.URL, "u", "p"); return err },
		"cinema": func() error { _, err := h.svc.ConnectWatch(profiles.Main, empty.URL, "u", "p"); return err },
		"music":  func() error { _, err := h.svc.ConnectMusic(profiles.Main, empty.URL, "u", "p", ""); return err },
	} {
		if err := call(); err == nil || !strings.Contains(err.Error(), "Não achei um servidor") {
			t.Errorf("%s: %v", name, err)
		}
	}
}
