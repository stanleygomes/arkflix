package core

import (
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/library"
	"github.com/stanleygomes/arkflix/desktop/internal/romm"
)

// RomM com a pasta do console num apelido (megadrive, gb, ps1): o jogo do
// servidor tem de cair no mesmo id do jogo local (que usa o slug do catálogo),
// senão aparece duplicado e nunca vira "baixado".
func TestRemoteIndexAliasSlug(t *testing.T) {
	idx := remoteIndex([]romm.Rom{{ID: 7, Platform: "megadrive", FsName: "Sonic.md"}})
	r, ok := idx[library.ID("genesis", "Sonic.md")]
	if !ok {
		t.Fatalf("apelido megadrive não casa com o jogo local de genesis: %v", idx)
	}
	if r.Platform != "genesis" {
		t.Fatalf("console do jogo remoto devia ser o do catálogo: %q", r.Platform)
	}
	if systemSlug("PS1") != "psx" || systemSlug("pico") != "" {
		t.Fatal("systemSlug")
	}
}
