package profiles_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/desktop/internal/profiles"
)

func TestMigrationKeepsRootAsMain(t *testing.T) {
	dir := t.TempDir()
	s := &profiles.Store{Dir: dir}
	all, err := s.All()
	if err != nil || len(all) != 1 || all[0].ID != profiles.Main {
		t.Fatalf("sem arquivo vira um perfil principal: %+v %v", all, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "profiles.json")); err == nil {
		t.Fatal("só ler não grava nada")
	}
	if !all[0].New || all[0].Avatar != "" {
		t.Fatalf("primeira vez: perfil a configurar, sem personagem: %+v", all[0])
	}
	if p, err := s.Update(profiles.Main, "Stanley", "sonic", profiles.Colors[1]); err != nil || p.New {
		t.Fatalf("configurar tira o New: %+v %v", p, err)
	}
	if again, _ := (&profiles.Store{Dir: dir}).All(); again[0].New || again[0].Avatar != "" {
		t.Fatalf("persistiu: %+v", again)
	}
	if _, err := s.Update(profiles.Main, "Stanley", "knight", profiles.Colors[1]); err != nil {
		t.Fatal("o avatar enviado é ignorado, sem erro")
	}
	os.Remove(filepath.Join(dir, "profiles.json"))
	s = &profiles.Store{Dir: dir}
	if s.DataDir(profiles.Main) != dir {
		t.Fatal("o principal usa a pasta raiz (dados de antes continuam)")
	}

}

func TestLifecycleAndPIN(t *testing.T) {
	dir := t.TempDir()
	s := &profiles.Store{Dir: dir}
	ana, err := s.Create("  Ana   Clara ", "cat", profiles.Colors[0])
	if err != nil || ana.Name != "Ana Clara" {
		t.Fatalf("criar: %+v %v", ana, err)
	}
	if st, err := os.Stat(s.DataDir(ana.ID)); err != nil || !st.IsDir() {
		t.Fatal("perfil novo ganha pasta própria")
	}
	for _, bad := range [][3]string{{"ana clara", "cat", profiles.Colors[0]}, {"", "cat", profiles.Colors[0]}, {"X", "cat", "#000"}, {strings.Repeat("a", 21), "cat", profiles.Colors[0]}} {
		if _, err := s.Create(bad[0], bad[1], bad[2]); err == nil {
			t.Fatalf("devia recusar %v", bad)
		}
	}
	if _, err := s.SetPIN(ana.ID, "", "12a4"); err == nil {
		t.Fatal("PIN com letra")
	}
	if _, err := s.SetPIN(ana.ID, "", "1234"); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "profiles.json"))
	if strings.Contains(string(raw), `"1234"`) {
		t.Fatal("PIN não pode ficar em texto puro")
	}
	if s.Check(ana.ID, "0000") != profiles.ErrPIN || s.Check(ana.ID, "1234") != nil {
		t.Fatal("conferir PIN")
	}
	if _, err := s.SetPIN(ana.ID, "9999", ""); err != profiles.ErrPIN {
		t.Fatal("trocar PIN pede o atual")
	}
	if err := s.Delete(ana.ID, "0000"); err != profiles.ErrPIN {
		t.Fatal("apagar perfil com PIN pede o PIN")
	}
	if err := s.Delete(profiles.Main, ""); err == nil {
		t.Fatal("principal não se apaga")
	}
	if _, err := s.SetKids(profiles.Main, true); err == nil {
		t.Fatal("principal não vira infantil")
	}
	os.WriteFile(filepath.Join(s.DataDir(ana.ID), "state.json"), []byte("{}"), 0o600)
	if err := s.Delete(ana.ID, "1234"); err != nil {
		t.Fatal(err)
	}
	trash, _ := filepath.Glob(filepath.Join(dir, "profiles", "apagados", ana.ID+"-*", "state.json"))
	if len(trash) != 1 {
		t.Fatal("pasta do perfil apagado vai pra profiles/apagados")
	}
	again := &profiles.Store{Dir: dir}
	if all, _ := again.All(); len(all) != 1 {
		t.Fatalf("persistência: %+v", all)
	}
}

func TestLimit(t *testing.T) {
	s := &profiles.Store{Dir: t.TempDir()}
	for i := 1; i < profiles.Max; i++ {
		if _, err := s.Create(string(rune('A'+i)), "ghost", profiles.Colors[1]); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Create("Z", "ghost", profiles.Colors[1]); err == nil {
		t.Fatal("limite de perfis")
	}
}

func TestSetLimits(t *testing.T) {
	dir := t.TempDir()
	s := &profiles.Store{Dir: dir}
	p, err := s.Create("Nina", "cat", profiles.Colors[0])
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range []struct {
		min int
		bed string
	}{{-1, ""}, {profiles.MaxDailyMinutes + 1, ""}, {30, "25:00"}, {30, "9:00"}, {30, "noite"}} {
		if _, err := s.SetLimits(p.ID, bad.min, bad.bed); err == nil {
			t.Errorf("limite inválido aceito: %+v", bad)
		}
	}
	if _, err := s.SetLimits(p.ID, 60, "21:00"); err != nil {
		t.Fatal(err)
	}
	got, _ := (&profiles.Store{Dir: dir}).Get(p.ID)
	if v := got.View(); v.DailyMinutes != 60 || v.Bedtime != "21:00" {
		t.Fatalf("limites não persistiram: %+v", v)
	}
}

func TestAvatarMigratesToInitial(t *testing.T) {
	dir := t.TempDir()
	old := `[{"id":"main","name":"Stanley","avatar":"mario","color":"#3a86d8"},{"id":"ab12","name":"Bia","avatar":"knight","color":"#d94848"}]`
	if err := os.WriteFile(filepath.Join(dir, "profiles.json"), []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	all, err := (&profiles.Store{Dir: dir}).All()
	if err != nil || len(all) != 2 {
		t.Fatalf("%v %v", all, err)
	}
	for _, p := range all {
		if p.Avatar != "" || p.Color == "" {
			t.Fatalf("personagem some, a cor fica: %+v", p)
		}
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "profiles.json"))
	if strings.Contains(string(raw), "mario") || strings.Contains(string(raw), "knight") {
		t.Fatalf("a migração grava no arquivo: %s", raw)
	}
}
