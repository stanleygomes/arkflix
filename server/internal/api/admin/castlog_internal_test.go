package admin

import (
	"strings"
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/store"
)

func TestCastLogClip(t *testing.T) {
	got := clip("/Videos/x/stream?api_key=cast_abc&static=true&token=zzz")
	if strings.Contains(got, "cast_abc") || strings.Contains(got, "zzz") || !strings.Contains(got, "static=true") {
		t.Fatalf("token vazou: %s", got)
	}
	if len(clip(strings.Repeat("a", 1000))) > castLogMaxValue+4 {
		t.Fatal("não cortou")
	}
}

func TestCastDecisionWhy(t *testing.T) {
	_, why := castDecision(&store.Item{Container: "matroska,webm"})
	if !strings.Contains(why, "container") {
		t.Fatalf("motivo: %s", why)
	}
}
