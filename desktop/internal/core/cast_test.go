package core_test

import (
	"strings"
	"testing"
	"time"

	"github.com/stanleygomes/arkflix/desktop/internal/castv2"
)

func waitCast(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for i := 0; i < 400; i++ {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("esperando: %s", what)
}

func TestCastToChromecast(t *testing.T) {
	h, _ := arkSetup(t)
	rx, err := castv2.NewFakeReceiver()
	if err != nil {
		t.Fatal(err)
	}
	defer rx.Close()

	if err := h.svc.CastLoad("m1", 0, false); err == nil {
		t.Fatal("sem Chromecast conectado, avisa")
	}
	if err := h.svc.CastConnect(rx.Device()); err != nil {
		t.Fatal(err)
	}
	if st := h.svc.CastStatus(); !st.Active || st.Device != "Sala" || st.Media != nil {
		t.Fatalf("conectado: %+v", st)
	}
	if err := h.svc.CastLoad("m1", 30, false); err != nil {
		t.Fatal(err)
	}
	ld := rx.Loads()[0]
	media := ld["media"].(map[string]any)
	cid := media["contentId"].(string)
	if !strings.Contains(cid, "/cinema/Videos/m1/stream") || !strings.Contains(cid, "api_key=cast_fake") || strings.Contains(cid, "tok-stanley") {
		t.Fatalf("a URL leva só o token do item: %s", cid)
	}
	if ld["currentTime"].(float64) != 30 || media["contentType"] != "video/mp4" || len(media["tracks"].([]any)) != 1 {
		t.Fatalf("LOAD: %+v", ld)
	}
	waitCast(t, "tocando", func() bool {
		st := h.svc.CastStatus()
		return st.Media != nil && st.Media.State == "PLAYING" && st.Item != nil && st.Item.ID == "m1"
	})

	if err := h.svc.CastCommand("pause", 0); err != nil {
		t.Fatal(err)
	}
	waitCast(t, "pausado", func() bool { s, _ := rx.State(); return s == "PAUSED" })
	h.svc.CastCommand("seek", 120)
	waitCast(t, "seek", func() bool { _, c := rx.State(); return c == 120 })
	h.svc.CastCommand("track", 3)
	h.svc.CastCommand("volume", 0.3)
	waitCast(t, "volume", func() bool { return h.svc.CastStatus().Volume == 0.3 })

	// perdeu o sinal: segue "ativo", reconectando, e volta
	rx.Drop()
	waitCast(t, "reconectando", func() bool { return h.svc.CastStatus().Reconnecting })
	if st := h.svc.CastStatus(); !st.Active || st.Media == nil {
		t.Fatalf("não some ao perder o sinal: %+v", st)
	}
	waitCast(t, "voltou", func() bool { st := h.svc.CastStatus(); return !st.Reconnecting && st.Media != nil })

	if err := h.svc.CastCommand("stop", 0); err != nil {
		t.Fatal(err)
	}
	waitCast(t, "parou", func() bool { return !h.svc.CastStatus().Active })
}

func TestCastResumeAfterRestart(t *testing.T) {
	h, _ := arkSetup(t)
	rx, _ := castv2.NewFakeReceiver()
	defer rx.Close()
	h.svc.CastConnect(rx.Device())
	h.svc.CastLoad("m1", 0, false)
	waitCast(t, "tocando", func() bool { return h.svc.CastStatus().Media != nil })
	// outro app aberto (sem a conexão): o vídeo segue no receptor e a barra volta
	h2, _ := arkSetup(t)
	h2.svc.CastConnect(rx.Device())
	waitCast(t, "achou o que já tocava", func() bool { st := h2.svc.CastStatus(); return st.Media != nil && st.Item != nil && st.Item.ID == "m1" })
}

func TestCastReceiverErrorAndCompatibleRetry(t *testing.T) {
	h, _ := arkSetup(t)
	rx, _ := castv2.NewFakeReceiver()
	defer rx.Close()
	h.svc.CastConnect(rx.Device())
	rx.ErrorLoad()
	if err := h.svc.CastLoad("m1", 0, false); err != nil {
		t.Fatal(err)
	}
	// a TV recusou: a sessão e a mídia ficam (a barra mostra o erro), não somem
	waitCast(t, "erro visível", func() bool {
		st := h.svc.CastStatus()
		return st.Active && st.Media != nil && st.Media.State == "IDLE" && st.Media.IdleReason == "ERROR" && st.Item != nil
	})
	if err := h.svc.CastLoad("m1", 0, true); err != nil {
		t.Fatal(err)
	}
	loads := rx.Loads()
	if len(loads) != 2 || loads[1]["media"].(map[string]any)["contentType"] != "application/x-mpegURL" {
		t.Fatalf("o segundo pedido é o modo compatível: %+v", loads)
	}
	waitCast(t, "tocando", func() bool { st := h.svc.CastStatus(); return st.Media != nil && st.Media.State == "PLAYING" })
}
