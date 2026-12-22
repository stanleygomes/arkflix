package core

import (
	"errors"

	"github.com/stanleygomes/arkflix/desktop/internal/library"
	"github.com/stanleygomes/arkflix/desktop/internal/romm"
)

// LocalGame acha neste PC o jogo que o app web mostra (um jogo do RomM ou do
// arkflix-server): pelo id no servidor, se o catálogo dele já está aqui, ou
// pelo console e nome no disco. Remote = está só no servidor (baixar antes).
func (s *Service) LocalGame(romID int, platform, fsName string) (GameView, error) {
	if slug := systemSlug(platform); slug != "" {
		platform = slug
	}
	id := library.ID(platform, romm.LocalName(fsName))
	u := s.cur()
	st := u.store.State()
	s.mu.Lock()
	defer s.mu.Unlock()
	var found *entry
	for i := range s.entries {
		e := &s.entries[i]
		if romID > 0 && e.romID == romID {
			found = e
			break
		}
		if found == nil && e.game.ID == id {
			found = e
		}
	}
	if found == nil {
		return GameView{}, errors.New("jogo não está neste PC")
	}
	if !u.allows(*found) {
		return GameView{}, errors.New("jogo não liberado no perfil infantil")
	}
	return s.view(*found, st), nil
}
