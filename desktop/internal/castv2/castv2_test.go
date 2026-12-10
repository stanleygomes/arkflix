package castv2

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"
)

type rec struct {
	mu sync.Mutex
	ss []Status
}

func (r *rec) on(s Status) { r.mu.Lock(); r.ss = append(r.ss, s); r.mu.Unlock() }
func (r *rec) last() Status {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.ss) == 0 {
		return Status{}
	}
	return r.ss[len(r.ss)-1]
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for i := 0; i < 400; i++ {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("esperando: %s", what)
}

func setup(t *testing.T) (*FakeReceiver, *Client, *rec) {
	t.Helper()
	pingEvery, readTimeout = 100*time.Millisecond, 400*time.Millisecond
	f, err := NewFakeReceiver()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(f.Close)
	r := &rec{}
	c, err := Dial(context.Background(), f.Device(), r.on)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Close)
	return f, c, r
}

var load = Load{URL: "https://ark.exemplo.com/cinema/Videos/x/stream?api_key=cast_abc", ContentType: "video/mp4", Duration: 600, StartAt: 30,
	Title: "Filme", Subtitle: "2020", Poster: "https://ark.exemplo.com/p.jpg", Tracks: []Track{{ID: 3, Name: "Português", Language: "por"}},
	TrackURLs: map[int]string{3: "https://ark.exemplo.com/s.vtt"}, CustomData: map[string]string{"itemId": "m1"}}

func TestWireRoundTrip(t *testing.T) {
	m := message{Source: "sender-0", Dest: "receiver-0", Namespace: nsReceiver, Payload: `{"type":"GET_STATUS"}`}
	got, err := decode(m.encode())
	if err != nil || got != m {
		t.Fatalf("%+v %v", got, err)
	}
	if _, err := decode([]byte{0x12, 0x20, 'x'}); err == nil {
		t.Fatal("protobuf truncado devia dar erro")
	}
}

func TestConnectLoadAndControls(t *testing.T) {
	f, c, r := setup(t)
	if st := c.Status(); !st.Connected || st.Device != "Sala" {
		t.Fatalf("conectado: %+v", st)
	}
	if err := c.Load(load); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "tocando", func() bool { m := r.last().Media; return m != nil && m.State == "PLAYING" })
	m := r.last().Media
	if m.Time != 30 || m.Duration != 600 || m.Title != "Filme" || len(m.Tracks) != 1 || m.Poster == "" {
		t.Fatalf("mídia: %+v", m)
	}
	var cd map[string]string
	json.Unmarshal(m.CustomData, &cd)
	if cd["itemId"] != "m1" {
		t.Fatalf("customData: %s", m.CustomData)
	}
	ld := f.Loads()[0]
	if ld["currentTime"].(float64) != 30 || ld["autoplay"] != true {
		t.Fatalf("LOAD: %+v", ld)
	}

	c.Pause()
	waitFor(t, "pausado", func() bool { return r.last().Media.State == "PAUSED" })
	c.Seek(300)
	waitFor(t, "seek", func() bool { return r.last().Media.Time == 300 })
	c.Play()
	waitFor(t, "tocando", func() bool { return r.last().Media.State == "PLAYING" })
	c.Track(3)
	waitFor(t, "legenda", func() bool { return r.last().Media.ActiveTrack == 3 })
	c.Track(-1)
	waitFor(t, "sem legenda", func() bool { return r.last().Media.ActiveTrack == -1 })
	c.Volume(0.4)
	waitFor(t, "volume", func() bool { return r.last().Volume == 0.4 })
	c.Mute(true)
	waitFor(t, "mudo", func() bool { return r.last().Muted })
}

func TestLoadFailureIsReported(t *testing.T) {
	f, c, _ := setup(t)
	f.FailLoad()
	if err := c.Load(load); err == nil {
		t.Fatal("LOAD_FAILED devia virar erro")
	}
	if err := c.Load(load); err != nil {
		t.Fatalf("depois da falha volta a funcionar: %v", err)
	}
}

func TestReconnectsAfterNetworkDrop(t *testing.T) {
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	f.Drop()
	waitFor(t, "reconectando", func() bool { return r.last().Reconnecting })
	// durante a queda o estado não some
	if c.Status().Media == nil {
		t.Fatal("a mídia não pode sumir ao perder o sinal")
	}
	if err := c.Pause(); err == nil {
		t.Fatal("comando sem conexão devia avisar")
	}
	waitFor(t, "voltou", func() bool {
		s := r.last()
		return s.Connected && !s.Reconnecting && s.Media != nil && s.Media.State == "PLAYING"
	})
	if err := c.Pause(); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "pausado depois de voltar", func() bool { return r.last().Media.State == "PAUSED" })
}

func TestHeartbeatTimeoutReconnects(t *testing.T) {
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	f.Silence(true)
	waitFor(t, "sem sinal", func() bool { return r.last().Reconnecting })
	f.Silence(false)
	waitFor(t, "voltou", func() bool { s := r.last(); return s.Connected && s.Media != nil })
}

func TestEndsWhenReceiverAppIsGone(t *testing.T) {
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	f.StopApp()
	waitFor(t, "sessão acabou", func() bool { return r.last().Ended })
	if c.Status().Media != nil {
		t.Fatal("sem mídia depois de acabar")
	}
}

func TestEndsIfAppGoneWhileDisconnected(t *testing.T) {
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	f.Silence(true)
	waitFor(t, "sem sinal", func() bool { return r.last().Reconnecting })
	f.StopApp()
	f.Silence(false)
	waitFor(t, "sessão acabou", func() bool { return r.last().Ended })
}

func TestFinishedVideoAndForeignSeek(t *testing.T) {
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	f.Seek(500) // outro aparelho mexeu: a gente acompanha
	waitFor(t, "seek de fora", func() bool { return r.last().Media.Time == 500 })
	f.Finish()
	waitFor(t, "terminou", func() bool { m := r.last().Media; return m != nil && m.State == "IDLE" && m.IdleReason == "FINISHED" })
	if r.last().Media.Title != "Filme" {
		t.Fatalf("a mídia (título) fica pro 'próximo episódio': %+v", r.last().Media)
	}
}

func TestStopClosesTheApp(t *testing.T) {
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	c.Stop()
	waitFor(t, "acabou", func() bool { return r.last().Ended })
	waitFor(t, "app fechado no receptor", func() bool { f.mu.Lock(); defer f.mu.Unlock(); return !f.app })
}

func TestJoinsRunningSession(t *testing.T) {
	// recarregar o app: outra conexão acha o vídeo que já toca no receptor
	f, c, r := setup(t)
	c.Load(load)
	waitFor(t, "tocando", func() bool { return r.last().Media != nil })
	c.Close()
	r2 := &rec{}
	c2, err := Dial(context.Background(), f.Device(), r2.on)
	if err != nil {
		t.Fatal(err)
	}
	defer c2.Close()
	waitFor(t, "achou a sessão", func() bool { m := r2.last().Media; return m != nil && m.Title == "Filme" && m.State == "PLAYING" })
}
