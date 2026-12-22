package core_test

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stanleygomes/arkflix/desktop/internal/core"
	"github.com/stanleygomes/arkflix/desktop/internal/fixture"
	"github.com/stanleygomes/arkflix/desktop/internal/profiles"
)

func TestRemoteRomM(t *testing.T) {
	h := setup(t)
	fake := fixture.NewFakeRomM()
	srv := httptest.NewServer(fake)
	defer srv.Close()

	if _, err := h.svc.ConnectRemote("http://192.168.0.10", "stanley", "senha123"); err == nil {
		t.Fatal("http fora desta máquina expõe o token")
	}
	if _, err := h.svc.ConnectRemote(srv.URL, "stanley", "errada"); err == nil || !strings.Contains(err.Error(), "senha") {
		t.Fatalf("senha errada: %v", err)
	}
	info, err := h.svc.ConnectRemote(srv.URL, "stanley", "senha123")
	if err != nil || !info.Connected || !info.Mine {
		t.Fatalf("conectar: %+v %v", info, err)
	}
	if ev := h.rec.waitTask(t, "remote"); ev.State != "done" {
		t.Fatalf("catálogo: %+v", ev)
	}
	raw, _ := os.ReadFile(filepath.Join(h.env.Data, "romm.json"))
	if strings.Contains(string(raw), "senha123") || !strings.Contains(string(raw), "token-do-app") {
		t.Fatalf("guarda o token, nunca a senha: %s", raw)
	}
	if st, _ := os.Stat(filepath.Join(h.env.Data, "romm.json")); st.Mode().Perm() != 0o600 {
		t.Fatalf("romm.json legível por outros: %v", st.Mode())
	}
	if s := h.svc.RemoteStatus(); s.Games != 3 {
		t.Fatalf("3 jogos de consoles conhecidos (pico fica de fora): %+v", s)
	}

	dkc := h.game(t, "Donkey Kong Country")
	if !dkc.Remote || dkc.Cover == "" || dkc.Year != 1992 || !strings.Contains(dkc.Summary, "servidor") {
		t.Fatalf("jogo remoto com metadados e capa do servidor: %+v", dkc)
	}
	smw := h.game(t, "Super Mario World")
	if smw.Remote {
		t.Fatal("jogo que já está aqui não duplica")
	}
	if err := h.svc.Play(dkc.ID, ""); err == nil || !strings.Contains(err.Error(), "baixe") {
		t.Fatalf("remoto não abre: %v", err)
	}
	if l, _ := h.svc.Saves(dkc.ID); len(l.States) != 0 {
		t.Fatal("remoto não tem saves locais")
	}

	if err := h.svc.DownloadGame(dkc.ID); err != nil {
		t.Fatal(err)
	}
	if ev := h.rec.waitTask(t, "download:"+dkc.ID); ev.State != "done" {
		t.Fatalf("download: %+v", ev)
	}
	if g := h.game(t, "Donkey Kong Country"); g.Remote || !g.Local {
		t.Fatalf("baixado vira local: %+v", g)
	}
	if _, err := os.Stat(filepath.Join(h.env.Settings.ImportDir, "snes", "Donkey Kong Country (U).zip")); err != nil {
		t.Fatal("arquivo na pasta de importação")
	}

	// save mais novo no servidor desce antes de jogar e sobe de volta depois
	fake.Put("saves", 3, "Super Mario World (U) [!].srm", []byte("do outro pc"), time.Now().Add(time.Minute))
	fake.Put("states", 3, "Super Mario World (U) [!] [2026-10-31 18-18-19].state", []byte("player web"), time.Now().Add(time.Minute))
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	h.rec.waitGame(t, "exited")
	srm := filepath.Join(h.env.Settings.Saves.RetroArchSaves, "Super Mario World (U) [!].srm")
	if data, _ := os.ReadFile(srm); string(data) != "do outro pc" {
		t.Fatalf("save do servidor devia substituir o mais velho daqui: %s", data)
	}
	if ev := h.rec.waitTask(t, "sync:"+smw.ID); ev.State != "done" || !slices.Contains(fake.Uploads(), "saves:3:Super Mario World (U) [!].srm") {
		t.Fatalf("envio: %+v %v", ev, fake.Uploads())
	}
	if matches, _ := filepath.Glob(filepath.Join(h.env.Settings.Saves.RetroArchStates, "*2026*")); len(matches) != 0 {
		t.Fatal("state do player web (nome com data) não entra")
	}

	// perfil que não ligou o servidor não sincroniza
	bia, _ := h.svc.CreateProfile("Bia", "cat", profiles.Colors[0])
	h.svc.SelectProfile(bia.ID, "")
	if s := h.svc.RemoteStatus(); s.Mine || s.Owner != "Jogador 1" {
		t.Fatalf("dono: %+v", s)
	}
	before := len(fake.Uploads())
	h.rec = &recorder{}
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	if len(fake.Uploads()) != before {
		t.Fatal("saves da Bia não vão pra conta do servidor")
	}
	h.svc.SelectProfile(profiles.Main, "")

	if err := h.svc.DisconnectRemote(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(h.env.Data, "romm.json")); !os.IsNotExist(err) {
		t.Fatal("desconectar apaga o token")
	}
	boot, _ := h.svc.Bootstrap()
	for _, g := range boot.Games {
		if g.Remote {
			t.Fatalf("remoto some ao desconectar: %s", g.Name)
		}
	}
}

// Jogou aqui sem internet (o save daqui não subiu) e no outro PC também: os
// dois mudaram desde a última sincronização. Mesmo com o daqui mais novo, o
// do servidor tem de ir pro lado (.servidor), senão o envio ao fechar o jogo
// apaga o progresso do outro PC sem deixar cópia.
func TestSaveConflictLocalNewer(t *testing.T) {
	h := setup(t)
	fake := fixture.NewFakeRomM()
	connect(t, h, fake)
	smw := h.game(t, "Super Mario World")
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	h.rec.waitGame(t, "exited")
	if ev := h.rec.waitTask(t, "sync:"+smw.ID); ev.State != "done" {
		t.Fatalf("primeira sincronização: %+v", ev)
	}

	now := time.Now()
	fake.Put("saves", 3, "Super Mario World (U) [!].srm", []byte("do outro pc"), now.Add(time.Minute))
	srm := filepath.Join(h.env.Settings.Saves.RetroArchSaves, "Super Mario World (U) [!].srm")
	if err := os.WriteFile(srm, []byte("daqui, offline"), 0o644); err != nil {
		t.Fatal(err)
	}
	os.Chtimes(srm, now.Add(2*time.Minute), now.Add(2*time.Minute))

	h.rec.reset()
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	h.rec.waitGame(t, "exited")
	if data, err := os.ReadFile(srm + ".servidor"); err != nil || string(data) != "do outro pc" {
		t.Fatalf("o save do outro PC devia ficar ao lado: %q %v", data, err)
	}
}

// Desligar o servidor com a lista dele ainda chegando: a atualização que
// termina depois não pode trazer os jogos remotos de volta.
func TestDisconnectDuringRefresh(t *testing.T) {
	h := setup(t)
	fake := fixture.NewFakeRomM()
	var gate atomic.Bool
	hold := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if gate.Load() && r.URL.Path == "/api/roms" {
			<-hold
		}
		fake.ServeHTTP(w, r)
	}))
	defer srv.Close()
	if _, err := h.svc.ConnectRemote(srv.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	if ev := h.rec.waitTask(t, "remote"); ev.State != "done" {
		t.Fatalf("catálogo: %+v", ev)
	}
	gate.Store(true)
	h.rec.reset()
	if err := h.svc.RefreshRemote(); err != nil {
		t.Fatal(err)
	}
	time.Sleep(100 * time.Millisecond) // a lista já foi pedida
	if err := h.svc.DisconnectRemote(); err != nil {
		t.Fatal(err)
	}
	close(hold)
	h.rec.waitTask(t, "remote")
	if s := h.svc.RemoteStatus(); s.Connected || s.Games != 0 {
		t.Fatalf("desligado: %+v", s)
	}
	boot, _ := h.svc.Bootstrap()
	for _, g := range boot.Games {
		if g.Remote {
			t.Fatalf("jogo remoto voltou depois de desligar: %s", g.Name)
		}
	}
}

// Jogou sem internet: o envio ao fechar falhou. Na próxima vez, com rede, os
// states daquela sessão têm de subir junto (não só o que mudou na nova).
func TestOfflineStatesGoUpLater(t *testing.T) {
	h := setup(t)
	fake := fixture.NewFakeRomM()
	var down atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() && r.Method == http.MethodPost {
			http.Error(w, "fora do ar", http.StatusBadGateway)
			return
		}
		fake.ServeHTTP(w, r)
	}))
	defer srv.Close()
	if _, err := h.svc.ConnectRemote(srv.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	if ev := h.rec.waitTask(t, "remote"); ev.State != "done" {
		t.Fatalf("catálogo: %+v", ev)
	}
	smw := h.game(t, "Super Mario World")
	now := time.Now()
	core.SetClock(h.svc, func() time.Time { return now })
	down.Store(true)
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	h.rec.waitGame(t, "exited")
	if ev := h.rec.waitTask(t, "sync:"+smw.ID); ev.State != "error" {
		t.Fatalf("envio sem rede falha: %+v", ev)
	}

	// uma hora depois, com rede: nada mudou nesta sessão, mas a outra ficou
	down.Store(false)
	core.SetClock(h.svc, func() time.Time { return now.Add(time.Hour) })
	h.rec.reset()
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	h.rec.waitGame(t, "exited")
	if ev := h.rec.waitTask(t, "sync:"+smw.ID); ev.State != "done" {
		t.Fatalf("envio: %+v", ev)
	}
	if up := fake.Uploads(); !slices.Contains(up, "states:3:Super Mario World (U) [!].state.auto") {
		t.Fatalf("state da sessão sem rede não subiu: %v", up)
	}

	// enviado, sai da pendência: a próxima sessão não manda de novo
	before := len(fake.Uploads())
	core.SetClock(h.svc, func() time.Time { return now.Add(2 * time.Hour) })
	h.rec.reset()
	if err := h.svc.Play(smw.ID, ""); err != nil {
		t.Fatal(err)
	}
	h.rec.waitGame(t, "exited")
	h.rec.waitTask(t, "sync:"+smw.ID)
	if up := fake.Uploads(); len(up) != before {
		t.Fatalf("reenviou o que já subiu: %v", up[before:])
	}
}

// Trocou de perfil com a lista do RomM do outro perfil ainda chegando: a
// atualização velha não pode segurar a vaga e pular a do perfil novo.
func TestProfileSwitchDuringRefresh(t *testing.T) {
	h := setup(t)
	fakeA, fakeB := fixture.NewFakeRomM(), fixture.NewFakeRomM()
	var gate atomic.Bool
	hold := make(chan struct{})
	srvA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if gate.Load() && r.URL.Path == "/api/roms" {
			select {
			case <-hold:
			case <-r.Context().Done():
			}
			return
		}
		fakeA.ServeHTTP(w, r)
	}))
	defer srvA.Close()
	defer close(hold) // antes do Close, que espera o pedido preso
	var listsB atomic.Int32
	srvB := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/roms" {
			listsB.Add(1)
		}
		fakeB.ServeHTTP(w, r)
	}))
	defer srvB.Close()

	if _, err := h.svc.ConnectRemote(srvA.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	h.rec.waitTask(t, "remote")
	bia, _ := h.svc.CreateProfile("Bia", "cat", profiles.Colors[0])
	h.rec.reset()
	h.svc.SelectProfile(bia.ID, "")
	h.rec.waitTask(t, "remote")
	h.rec.reset()
	if _, err := h.svc.ConnectRemote(srvB.URL, "stanley", "senha123"); err != nil {
		t.Fatal(err)
	}
	h.rec.waitTask(t, "remote")

	gate.Store(true)
	h.rec.reset()
	h.svc.SelectProfile(profiles.Main, "") // lista do A fica presa
	time.Sleep(100 * time.Millisecond)
	before := listsB.Load()
	h.svc.SelectProfile(bia.ID, "")
	deadline := time.Now().Add(5 * time.Second)
	for listsB.Load() == before && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if listsB.Load() == before {
		t.Fatal("a lista do RomM da Bia não foi pedida depois da troca")
	}
	for time.Now().Before(deadline) {
		if s := h.svc.RemoteStatus(); s.Games == 3 && strings.HasPrefix(s.Base, srvB.URL) {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("catálogo da Bia: %+v", h.svc.RemoteStatus())
}
