package core

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/stanleygomes/arkflix/desktop/internal/arkserver"
	"github.com/stanleygomes/arkflix/desktop/internal/jellyfin"
	"github.com/stanleygomes/arkflix/desktop/internal/profiles"
)

// Perfil = conta (igual ao web): cada login é um perfil. Os dados locais do
// perfil (saves, favoritos, controle) ficam na pasta dele; a conta do RomM, do
// Jellyfin e do Navidrome também são dele.

// remotePaths: onde mora a ligação com o RomM de um perfil (o principal usa a
// pasta de dados raiz, como sempre).
func (s *Service) remotePaths(id string) (file, dir string) {
	if id == profiles.Main {
		return filepath.Join(s.profiles.Dir, "romm.json"), filepath.Join(s.opt.Cache, "romm")
	}
	return filepath.Join(s.profiles.DataDir(id), "romm.json"), filepath.Join(s.opt.Cache, "romm-"+id)
}

// swapRemote passa a ligação com o RomM para a do perfil. Perfil local (sem
// conta) que não ligou nenhum enxerga o do principal, sem sincronizar saves
// (como era antes). Perfil de conta nunca herda.
func (s *Service) swapRemote(id string) {
	file, dir := s.remotePaths(id)
	r := s.remote
	from, fromDir := file, dir
	if _, err := os.Stat(file); err != nil && id != profiles.Main {
		if p, perr := s.profiles.Get(id); perr == nil && p.Username == "" {
			from, fromDir = s.remotePaths(profiles.Main)
		}
	}
	r.mu.Lock()
	r.file, r.dir = file, fromDir
	r.conn, r.roms, r.updated = nil, nil, 0
	r.mu.Unlock()
	r.loadFrom(from)
	if conn, _ := r.snapshot(); conn != nil && s.dl != nil {
		s.startRemoteRefresh()
	}
	_ = dir
}

// migrateRemote: antes só havia um RomM no app, com um "dono" (o perfil dos
// saves). Agora cada perfil tem o seu: o arquivo vai pra pasta do dono.
func (s *Service) migrateRemote() {
	file := filepath.Join(s.profiles.Dir, "romm.json")
	var c remoteConn
	if err := readJSON(file, &c); err != nil || c.Token == "" || c.Owner == "" || c.Owner == profiles.Main {
		return
	}
	if _, err := s.profiles.Get(c.Owner); err != nil {
		return
	}
	dest, dir := s.remotePaths(c.Owner)
	if os.MkdirAll(filepath.Dir(dest), 0o700) != nil || os.Rename(file, dest) != nil {
		return
	}
	os.Rename(filepath.Join(s.opt.Cache, "romm"), dir)
}

// SignInResult: o perfil da conta e as seções que ela abre.
type SignInResult struct {
	Profile profiles.View `json:"profile"`
	Apps    []string      `json:"apps"` // games, cinema, music
	Created bool          `json:"created"`
}

var signInKinds = map[string]bool{"arkflix": true, "jellyfin": true, "navidrome": true, "romm": true}

// SignIn entra numa conta (arkflix, jellyfin, navidrome ou romm). Cada conta é
// um perfil: o que já era dela volta, senão nasce um com nome e cor do usuário.
// Um login arkflix abre Games, Cinema e Music de uma vez.
func (s *Service) SignIn(kind, host, user, pass string) (SignInResult, error) {
	if err := s.adult(); err != nil {
		return SignInResult{}, err
	}
	user = strings.TrimSpace(user)
	if !signInKinds[kind] {
		return SignInResult{}, errors.New("tipo de servidor desconhecido")
	}
	if strings.TrimSpace(host) == "" || user == "" || pass == "" {
		return SignInResult{}, errors.New("preencha endereço, usuário e senha")
	}
	base, err := jellyfin.NormalizeBase(host)
	if err != nil {
		return SignInResult{}, err
	}
	server := base
	if kind == "arkflix" {
		server = arkserver.Root(base)
		if err := s.checkArk(server); err != nil {
			return SignInResult{}, err
		}
	}
	prev := s.cur().id
	target, created, err := s.profileFor(kind, server, user, prev)
	if err != nil {
		return SignInResult{}, err
	}
	if target != prev {
		if err := s.activate(target); err != nil {
			return SignInResult{}, err
		}
	}
	apps, err := s.connectKind(kind, server, host, user, pass, target)
	if err != nil {
		if target != prev {
			s.activate(prev)
			if created {
				s.profiles.Delete(target, "")
				s.forgetWatch(target)
				s.forgetMusic(target)
			}
			s.scan()
		}
		return SignInResult{}, err
	}
	p, _, err := s.profiles.SignIn(kind, server, user, target)
	if err != nil {
		return SignInResult{}, err
	}
	s.scan()
	s.opt.Emitter.Emit("library", s.views())
	return SignInResult{Profile: p.View(), Apps: apps, Created: created}, nil
}

// checkArk confere que a raiz é um arkflix-server, com erro honesto: 404 =
// não achei servidor; sem resposta = não deu pra falar; só 401/403 é senha.
func (s *Service) checkArk(root string) error {
	if _, ok := s.arkProbe(root, true); ok {
		return nil
	}
	resp, err := s.ark.http.Get(root + "/api/v1/info")
	if err != nil {
		return errors.New("Não deu pra falar com esse servidor. Confira o endereço e a internet")
	}
	resp.Body.Close()
	if resp.StatusCode == http.StatusOK {
		return errors.New("isso não parece um arkflix-server")
	}
	return errors.New("Não achei um arkflix-server nesse endereço")
}

// profileFor acha o perfil da conta, ou diz qual usar/criar. O principal ainda
// virgem (primeira vez) fica com a primeira conta. created: o perfil é novo.
func (s *Service) profileFor(kind, server, user, cur string) (id string, created bool, err error) {
	all, err := s.profiles.All()
	if err != nil {
		return "", false, err
	}
	for _, p := range all {
		if p.Kids {
			continue
		}
		if p.Username != "" && p.Kind == kind && strings.EqualFold(strings.TrimRight(p.Server, "/"), strings.TrimRight(server, "/")) && strings.EqualFold(p.Username, user) {
			return p.ID, false, nil
		}
		if p.Username == "" && s.hasAccount(p.ID, server, user) {
			s.profiles.SetAccount(p.ID, kind, server, user)
			return p.ID, false, nil
		}
	}
	for _, p := range all {
		if p.ID == profiles.Main && p.New {
			return p.ID, false, nil
		}
	}
	p, created, err := s.profiles.SignIn(kind, server, user, "")
	return p.ID, created, err
}

// hasAccount: o perfil (de antes desta versão) já tem esta conta vinculada.
func (s *Service) hasAccount(id, server, user string) bool {
	same := func(base, u string) bool {
		return strings.EqualFold(u, user) && strings.EqualFold(arkserver.Root(base), strings.TrimRight(server, "/"))
	}
	if l := s.watchLinkOf(id); l != nil && same(l.Base, l.User) {
		return true
	}
	if l := s.musicLinkOf(id); l != nil && same(l.Base, l.User) {
		return true
	}
	var c remoteConn
	file, _ := s.remotePaths(id)
	return readJSON(file, &c) == nil && c.Token != "" && same(c.Base, c.User)
}

// connectKind liga as seções da conta ao perfil. No arkflix, entra nas três;
// se nem uma abrir, devolve o primeiro erro.
func (s *Service) connectKind(kind, server, host, user, pass, profile string) ([]string, error) {
	var apps []string
	var first error
	try := func(app string, err error) {
		if err == nil {
			apps = append(apps, app)
		} else if first == nil {
			first = err
		}
	}
	switch kind {
	case "arkflix":
		_, err := s.ConnectRemote(server, user, pass)
		try("games", err)
		if err != nil && isAuth(err) {
			return nil, err
		}
		_, err = s.ConnectWatch(profile, server, user, pass)
		try("cinema", err)
		_, err = s.ConnectMusic(profile, server, user, pass, "")
		try("music", err)
	case "romm":
		_, err := s.ConnectRemote(host, user, pass)
		try("games", err)
	case "jellyfin":
		_, err := s.ConnectWatch(profile, host, user, pass)
		try("cinema", err)
	case "navidrome":
		_, err := s.ConnectMusic(profile, host, user, pass, "")
		try("music", err)
	}
	if len(apps) == 0 {
		return nil, first
	}
	return apps, nil
}

func isAuth(err error) bool { return strings.Contains(err.Error(), "usuário ou senha errados") }

// SignOut tira a conta do perfil: desliga as seções e, fora o principal,
// apaga o perfil (a pasta dele vai pra profiles/apagados/). Quem sai é o
// perfil em uso; a interface volta pra "Quem está usando?" ou pro login.
func (s *Service) SignOut(pin string) error {
	if err := s.adult(); err != nil {
		return err
	}
	id := s.cur().id
	if s.Running() != "" {
		return errors.New("feche o jogo antes de sair")
	}
	if err := s.profiles.Check(id, pin); err != nil {
		return err
	}
	s.DisconnectWatch(id)
	s.DisconnectMusic(id)
	if conn, _ := s.remote.snapshot(); conn != nil && conn.Owner == id {
		if err := s.DisconnectRemote(); err != nil {
			return err
		}
	}
	if id == profiles.Main {
		return s.profiles.ClearAccount(id)
	}
	if err := s.activate(profiles.Main); err != nil {
		return err
	}
	s.scan()
	if err := s.profiles.Delete(id, pin); err != nil {
		return fmt.Errorf("sair: %w", err)
	}
	os.RemoveAll(filepath.Join(s.opt.Cache, "romm-"+id))
	s.forgetWatch(id)
	s.forgetMusic(id)
	return nil
}

func readJSON(path string, v any) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, v)
}
