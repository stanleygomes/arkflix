package core_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/fixture"
	"github.com/stanleygomes/arkflix/desktop/internal/profiles"
)

func TestSignInArkflix(t *testing.T) {
	h := setup(t)
	fake := fixture.NewFakeArkServer()
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)

	// senha errada: nada é criado e o erro é de senha (nem de servidor)
	if _, err := h.svc.SignIn("arkflix", srv.URL, "stanley", "errada"); err == nil || !strings.Contains(err.Error(), "senha") {
		t.Fatalf("senha errada: %v", err)
	}
	if st, _ := h.svc.Profiles(); len(st.Profiles) != 1 {
		t.Fatalf("login que falhou não cria perfil: %+v", st.Profiles)
	}

	// conta nova: perfil novo com o nome do usuário (o principal "Jogador 1" já
	// estava configurado e segue sem conta)
	r, err := h.svc.SignIn("arkflix", srv.URL, "stanley", "senha123")
	if err != nil {
		t.Fatal(err)
	}
	if r.Profile.ID == profiles.Main || !r.Created || r.Profile.Name != "Stanley" || r.Profile.Kind != "arkflix" || !slices.Contains(r.Apps, "games") || !slices.Contains(r.Apps, "cinema") {
		t.Fatalf("primeira conta: %+v", r)
	}
	if !h.svc.RemoteStatus().Connected || !h.svc.WatchStatus().Connected {
		t.Fatal("um login Arkflix abre Games e Cinema")
	}

	// de novo, a mesma conta: o mesmo perfil, sem duplicar
	again, err := h.svc.SignIn("arkflix", srv.URL+"/", "stanley", "senha123")
	if err != nil || again.Profile.ID != r.Profile.ID || again.Created {
		t.Fatalf("mesma conta: %+v %v", again, err)
	}

	// outra conta (outro servidor): perfil novo e ativo, sem herdar a ligação do primeiro
	srv2 := httptest.NewServer(fixture.NewFakeArkServer())
	t.Cleanup(srv2.Close)
	second, err := h.svc.SignIn("arkflix", srv2.URL, "stanley", "senha123")
	if err != nil || !second.Created || second.Profile.Name != "Stanley 2" || second.Profile.ID == r.Profile.ID {
		t.Fatalf("segunda conta: %+v %v", second, err)
	}
	if s := h.svc.RemoteStatus(); !s.Connected || s.Base != srv2.URL+"/games" || !s.Mine {
		t.Fatalf("RomM da Nina: %+v", s)
	}
	h.svc.SelectProfile(r.Profile.ID, "")
	if s := h.svc.RemoteStatus(); s.User != "stanley" {
		t.Fatalf("cada perfil com o seu RomM: %+v", s)
	}

	// sair: o perfil da Nina some e volta o principal
	h.svc.SelectProfile(second.Profile.ID, "")
	if err := h.svc.SignOut(""); err != nil {
		t.Fatal(err)
	}
	if st, _ := h.svc.Profiles(); len(st.Profiles) != 2 || st.Current != profiles.Main {
		t.Fatalf("depois de sair: %+v", st)
	}
	h.svc.SelectProfile(r.Profile.ID, "")
	if s := h.svc.RemoteStatus(); s.User != "stanley" {
		t.Fatalf("o perfil do Stanley segue com a conta: %+v", s)
	}
}

func TestSignInErrosHonestos(t *testing.T) {
	h := setup(t)
	notFound := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(notFound.Close)
	if _, err := h.svc.SignIn("arkflix", notFound.URL, "u", "p"); err == nil || !strings.Contains(err.Error(), "Não achei") {
		t.Fatalf("404: %v", err)
	}
	if _, err := h.svc.SignIn("arkflix", "http://127.0.0.1:1", "u", "p"); err == nil || strings.Contains(err.Error(), "senha") {
		t.Fatalf("fora do ar não é senha errada: %v", err)
	}
	if _, err := h.svc.SignIn("ftp", notFound.URL, "u", "p"); err == nil {
		t.Fatal("tipo desconhecido")
	}
}
