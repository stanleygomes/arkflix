package core

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/stanleygomes/arkflix/desktop/internal/arkserver"
	"github.com/stanleygomes/arkflix/desktop/internal/castv2"
)

// Chromecast: o app manda o link de stream (token curto, só leitura, só do
// item) pro Default Media Receiver, que busca o vídeo sozinho. A conexão fica
// no Go (heartbeat e reconexão); a interface só mostra o estado que chega no
// evento "cast". O progresso volta pro servidor pelo mesmo caminho do player.

// CastState é o que a interface vê.
type CastState struct {
	Active       bool          `json:"active"` // há sessão (mesmo reconectando)
	Reconnecting bool          `json:"reconnecting"`
	Device       string        `json:"device"`
	Volume       float64       `json:"volume"`
	Muted        bool          `json:"muted"`
	Media        *castv2.Media `json:"media"`
	Item         *castItemView `json:"item"`
}

type castItemView struct {
	ID string `json:"id"`
}

type castCustom struct {
	ItemID    string `json:"itemId"`
	SourceID  string `json:"sourceId"`
	SessionID string `json:"sessionId"`
}

type castState struct {
	mu      sync.Mutex
	cl      *castv2.Client
	dev     castv2.Device
	st      castv2.Status
	started string // sessão de reprodução já avisada ao servidor
	last    *castPlay
	ticker  *time.Ticker
	loading bool
}

type castPlay struct {
	custom castCustom
	time   float64
}

// CastDevices procura Chromecasts na rede (mDNS, ~3 s).
func (s *Service) CastDevices() ([]castv2.Device, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	return castv2.Discover(ctx, 3*time.Second)
}

// CastConnect conecta no aparelho escolhido (e guarda pra voltar ao reabrir).
func (s *Service) CastConnect(dev castv2.Device) error {
	if err := s.adult(); err != nil {
		return err
	}
	s.castDisconnect(false)
	return s.castDial(dev)
}

func (s *Service) castDial(dev castv2.Device) error {
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	cl, err := castv2.Dial(ctx, dev, s.castOnStatus)
	if err != nil {
		return err
	}
	s.cast.mu.Lock()
	s.cast.cl, s.cast.dev = cl, dev
	s.cast.mu.Unlock()
	if raw, err := json.Marshal(dev); err == nil {
		writePrivate(s.castFile(), json.RawMessage(raw))
	}
	return nil
}

func (s *Service) castFile() string { return s.opt.Cache + "/cast-device.json" }

// CastResume volta pra sessão do Chromecast que já estava aberta (ao reabrir o
// app, ou de outra janela): se o vídeo ainda toca, a barra aparece de novo.
func (s *Service) CastResume() error {
	var dev castv2.Device
	if err := readJSON(s.castFile(), &dev); err != nil || dev.Host == "" {
		return nil
	}
	s.cast.mu.Lock()
	has := s.cast.cl != nil
	s.cast.mu.Unlock()
	if has {
		return nil
	}
	if err := s.castDial(dev); err != nil {
		return nil // aparelho desligado ou fora da rede: sem barra, sem erro
	}
	return nil
}

func (s *Service) castDisconnect(forget bool) {
	s.cast.mu.Lock()
	cl := s.cast.cl
	s.cast.cl, s.cast.st = nil, castv2.Status{}
	s.cast.mu.Unlock()
	if cl != nil {
		cl.Close()
	}
	if forget {
		s.castForget()
	}
}

func (s *Service) castForget() { removeFile(s.castFile()) }

// castOnStatus: o receptor mudou. Guarda, avisa a interface, grava progresso.
func (s *Service) castOnStatus(st castv2.Status) {
	s.cast.mu.Lock()
	before := s.cast.st
	s.cast.st = st
	s.cast.mu.Unlock()
	s.opt.Emitter.Emit("cast", s.CastStatus())
	s.castProgress(before, st)
	if st.Ended {
		s.cast.mu.Lock()
		s.cast.cl = nil
		s.cast.mu.Unlock()
		s.castForget()
	}
}

// CastStatus é o estado atual (a interface também recebe pelo evento).
func (s *Service) CastStatus() CastState {
	s.cast.mu.Lock()
	defer s.cast.mu.Unlock()
	st := s.cast.st
	out := CastState{Active: s.cast.cl != nil && !st.Ended, Reconnecting: st.Reconnecting, Device: st.Device, Volume: st.Volume, Muted: st.Muted, Media: st.Media}
	if st.Media != nil {
		var c castCustom
		if json.Unmarshal(st.Media.CustomData, &c) == nil && c.ItemID != "" {
			out.Item = &castItemView{ID: c.ItemID}
		}
	}
	return out
}

// CastLoad manda o filme ou episódio pro Chromecast conectado.
// compatible = modo HLS ("tentar de novo" depois que a TV recusou o arquivo).
func (s *Service) CastLoad(id string, start float64, compatible bool) error {
	s.cast.mu.Lock()
	cl := s.cast.cl
	s.cast.mu.Unlock()
	if cl == nil {
		return errors.New("escolha um Chromecast primeiro")
	}
	ac, err := s.arkConn()
	if err != nil || ac.source != "jellyfin" {
		return errors.New("transmitir só funciona com o arkflix-server na conta de Cinema")
	}
	root := arkserver.Root(ac.client.Base)
	if !castReachable(root) {
		return errors.New("o Chromecast só alcança servidor com https público (ou na rede de casa)")
	}
	ctx, cancel := watchCtx()
	defer cancel()
	link, err := ac.client.CastLink(ctx, id, compatible)
	if err != nil {
		return err
	}
	base := root + "/cinema"
	custom := castCustom{ItemID: id, SourceID: id, SessionID: newSessionID()}
	l := castv2.Load{URL: base + link.MediaPath, ContentType: link.ContentType, Duration: link.Duration, StartAt: start,
		Title: link.Title, Subtitle: link.Subtitle, Poster: base + link.PosterPath, CustomData: custom, TrackURLs: map[int]string{}}
	for _, t := range link.Subtitles {
		tid := t.Index + 1
		name := t.Title
		if name == "" {
			name = t.Language
		}
		l.Tracks = append(l.Tracks, castv2.Track{ID: tid, Name: name, Language: t.Language})
		l.TrackURLs[tid] = base + t.Path
	}
	return cl.Load(l)
}

// CastCommand: play, pause, seek (arg = segundos), volume (arg = 0..1), mute
// (arg 1 = mudo), track (arg = id da legenda, -1 = sem), stop.
func (s *Service) CastCommand(cmd string, arg float64) error {
	s.cast.mu.Lock()
	cl := s.cast.cl
	s.cast.mu.Unlock()
	if cl == nil {
		return errors.New("nenhum Chromecast conectado")
	}
	switch cmd {
	case "play":
		return cl.Play()
	case "pause":
		return cl.Pause()
	case "seek":
		return cl.Seek(max(0, arg))
	case "volume":
		return cl.Volume(max(0, min(1, arg)))
	case "mute":
		return cl.Mute(arg != 0)
	case "track":
		return cl.Track(int(arg))
	case "stop":
		err := cl.Stop()
		s.castForget()
		return err
	}
	return errors.New("comando do Chromecast desconhecido")
}

// castProgress grava o ponto em que parou (continuar assistindo) e abre o
// próximo episódio quando termina.
func (s *Service) castProgress(before, now castv2.Status) {
	var cur castCustom
	if now.Media != nil {
		json.Unmarshal(now.Media.CustomData, &cur)
	}
	report := func(event string, c castCustom, pos float64, paused bool) {
		go s.WatchReport(event, c.ItemID, c.SessionID, c.SourceID, pos, paused)
	}
	s.cast.mu.Lock()
	if now.Media != nil && cur.ItemID != "" {
		s.cast.last = &castPlay{custom: cur, time: now.Media.Time}
	}
	last := s.cast.last
	started := s.cast.started
	s.cast.mu.Unlock()

	playing := now.Media != nil && now.Media.State == "PLAYING" && cur.ItemID != ""
	if playing && started != cur.SessionID {
		s.cast.mu.Lock()
		s.cast.started = cur.SessionID
		s.cast.mu.Unlock()
		report("start", cur, now.Media.Time, false)
	}
	if bm, nm := before.Media, now.Media; bm != nil && nm != nil && bm.State == "PLAYING" && nm.State == "PAUSED" && cur.ItemID != "" {
		report("progress", cur, nm.Time, true)
	}
	finished := now.Media != nil && now.Media.State == "IDLE" && now.Media.IdleReason == "FINISHED" && (before.Media == nil || before.Media.IdleReason != "FINISHED")
	switch {
	case finished && cur.ItemID != "":
		report("stop", cur, now.Media.Duration, true)
		go s.castNext(cur.ItemID)
	case (now.Media == nil || now.Ended) && before.Media != nil && last != nil && !before.Reconnecting:
		report("stop", last.custom, last.time, true)
		s.cast.mu.Lock()
		s.cast.last, s.cast.started = nil, ""
		s.cast.mu.Unlock()
	}
}

// castTick manda o progresso de 10 em 10 s enquanto toca.
func (s *Service) castTick() {
	s.cast.mu.Lock()
	st := s.cast.st
	s.cast.mu.Unlock()
	if st.Media == nil || st.Media.State != "PLAYING" {
		return
	}
	var c castCustom
	if json.Unmarshal(st.Media.CustomData, &c) != nil || c.ItemID == "" {
		return
	}
	elapsed := float64(time.Now().UnixMilli()-st.Media.At) / 1000
	s.WatchReport("progress", c.ItemID, c.SessionID, c.SourceID, st.Media.Time+elapsed, false)
}

func (s *Service) castNext(id string) {
	c, err := s.watchAPI()
	if err != nil {
		return
	}
	ctx, cancel := watchCtx()
	defer cancel()
	it, err := c.Item(ctx, id)
	if err != nil || it.Type != "Episode" || it.SeriesID == "" {
		return
	}
	eps, err := c.Episodes(ctx, it.SeriesID, "")
	if err != nil {
		return
	}
	for i, e := range eps {
		if e.ID == id && i+1 < len(eps) {
			s.CastLoad(eps[i+1].ID, 0, false)
			return
		}
	}
}

// castLoop: progresso a cada 10 s (só faz algo enquanto toca).
func (s *Service) castLoop() {
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for range t.C {
		s.castTick()
	}
}

func newSessionID() string {
	b := make([]byte, 8)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func removeFile(p string) { os.Remove(p) }

// castReachable: https, ou http só na rede de casa (o Chromecast está lá).
func castReachable(root string) bool {
	if strings.HasPrefix(root, "https://") {
		return true
	}
	u, err := url.Parse(root)
	if err != nil || u.Scheme != "http" {
		return false
	}
	h := u.Hostname()
	if ip := net.ParseIP(h); ip != nil {
		return ip.IsPrivate() || ip.IsLoopback()
	}
	return strings.HasSuffix(h, ".local") || strings.HasSuffix(h, ".lan")
}
