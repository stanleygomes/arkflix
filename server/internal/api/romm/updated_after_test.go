package romm_test

import (
	"slices"
	"testing"
)

// updated_after no mesmo segundo do updated_at gravado (9 casas fixas): o
// parâmetro também tem de ir no formato do banco, senão "...:05Z" fica
// depois de "...:05.300000000Z" e a ROM mudada some do sync.
func TestRomsUpdatedAfterSameSecond(t *testing.T) {
	e := newEnv(t)
	tok := e.nina()
	if _, err := e.k.Store.DB.Exec(`UPDATE items SET updated_at = CASE id WHEN ? THEN '2026-03-01T10:00:05.300000000Z' ELSE '2026-03-01T10:00:04.000000000Z' END WHERE kind = 'rom'`, e.ids.RomSuper); err != nil {
		t.Fatal(err)
	}
	if got := names(e.page("/api/roms?updated_after=2026-03-01T10:00:05Z", tok)); !slices.Equal(got, []string{"Super Teste"}) {
		t.Errorf("updated_after: %v", got)
	}
}
