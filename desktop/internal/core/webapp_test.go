package core_test

import (
	"net/http/httptest"
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/fixture"
)

func TestLocalGame(t *testing.T) {
	h := setup(t)
	smw := h.game(t, "Super Mario World")

	g, err := h.svc.LocalGame(0, smw.System, smw.FileName)
	if err != nil || g.ID != smw.ID || g.Remote {
		t.Fatalf("pelo console e nome no disco: %+v %v", g, err)
	}
	if _, err := h.svc.LocalGame(0, "snes", "Não Existe.sfc"); err == nil {
		t.Fatal("jogo que não está aqui devia dar erro")
	}

	srv := httptest.NewServer(fixture.NewFakeRomM())
	defer srv.Close()
	if _, err := h.svc.ConnectRemote(srv.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	if ev := h.rec.waitTask(t, "remote"); ev.State != "done" {
		t.Fatalf("catálogo: %+v", ev)
	}
	dkc, err := h.svc.LocalGame(1, "", "")
	if err != nil || !dkc.Remote || dkc.Name != "Donkey Kong Country" {
		t.Fatalf("pelo id do servidor, ainda não baixado: %+v %v", dkc, err)
	}
	if g, err := h.svc.LocalGame(3, "", ""); err != nil || g.ID != smw.ID || g.Remote || !g.OnServer {
		t.Fatalf("local e no servidor: %+v %v", g, err)
	}
}
