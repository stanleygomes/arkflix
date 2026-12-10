package castv2

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"math/big"
	"net"
	"strconv"
	"sync"
	"time"
)

// FakeReceiver é um Chromecast de mentira (CASTV2 de verdade sobre TLS) pros
// testes: abre o Default Media Receiver, aceita LOAD/PLAY/PAUSE/SEEK, manda
// MEDIA_STATUS, e deixa derrubar a rede, calar o heartbeat ou terminar o vídeo.
type FakeReceiver struct {
	ln net.Listener

	mu       sync.Mutex
	conns    []net.Conn
	app      bool
	media    map[string]any
	state    string
	idle     string
	cur      float64
	active   []int
	volume   float64
	muted    bool
	loads    []map[string]any
	failLoad bool
	errLoad  bool
	silent   bool
	session  int
}

// NewFakeReceiver sobe o receptor em 127.0.0.1.
func NewFakeReceiver() (*FakeReceiver, error) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "fake"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, _ := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}})
	if err != nil {
		return nil, err
	}
	f := &FakeReceiver{ln: ln, volume: 1, state: "IDLE", session: 1}
	go f.accept()
	return f, nil
}

// Device é o endereço do receptor falso.
func (f *FakeReceiver) Device() Device {
	h, p, _ := net.SplitHostPort(f.ln.Addr().String())
	port, _ := strconv.Atoi(p)
	return Device{ID: "fake", Name: "Sala", Host: h, Port: port}
}

func (f *FakeReceiver) Close() {
	f.ln.Close()
	f.Drop()
}

// Drop derruba todas as conexões (a rede caiu); o app e o vídeo seguem no receptor.
func (f *FakeReceiver) Drop() {
	f.mu.Lock()
	cs := f.conns
	f.conns = nil
	f.mu.Unlock()
	for _, c := range cs {
		c.Close()
	}
}

// Silence faz o receptor parar de responder (nem PONG): o cliente tem de notar.
func (f *FakeReceiver) Silence(on bool) { f.mu.Lock(); f.silent = on; f.mu.Unlock() }

// FailLoad faz o próximo LOAD falhar.
func (f *FakeReceiver) FailLoad() { f.mu.Lock(); f.failLoad = true; f.mu.Unlock() }

// ErrorLoad faz o próximo LOAD terminar em IDLE/ERROR (a TV não decodifica).
func (f *FakeReceiver) ErrorLoad() { f.mu.Lock(); f.errLoad = true; f.mu.Unlock() }

// Loads são os LOAD recebidos.
func (f *FakeReceiver) Loads() []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]map[string]any(nil), f.loads...)
}

// State é o estado do player ("PLAYING"...) e o tempo.
func (f *FakeReceiver) State() (string, float64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.state, f.cur
}

// Finish termina o vídeo (IDLE, FINISHED).
func (f *FakeReceiver) Finish() {
	f.mu.Lock()
	f.state, f.idle = "IDLE", "FINISHED"
	f.mu.Unlock()
	f.broadcastMedia(0)
}

// StopApp fecha o app no receptor (outro app tomou a TV, ou ela desligou).
func (f *FakeReceiver) StopApp() {
	f.mu.Lock()
	f.app, f.media, f.state, f.idle = false, nil, "IDLE", ""
	f.mu.Unlock()
	f.broadcastReceiver()
}

// Seek move o receptor sem o cliente pedir (outro aparelho).
func (f *FakeReceiver) Seek(t float64) { f.mu.Lock(); f.cur = t; f.mu.Unlock(); f.broadcastMedia(0) }

func (f *FakeReceiver) accept() {
	for {
		c, err := f.ln.Accept()
		if err != nil {
			return
		}
		f.mu.Lock()
		f.conns = append(f.conns, c)
		f.mu.Unlock()
		go f.serve(c)
	}
}

func (f *FakeReceiver) reply(c net.Conn, src, dst, ns string, v any) {
	raw, _ := json.Marshal(v)
	writeFrame(c, message{Source: src, Dest: dst, Namespace: ns, Payload: string(raw)})
}

func (f *FakeReceiver) receiverStatus() map[string]any {
	st := map[string]any{"volume": map[string]any{"level": f.volume, "muted": f.muted}}
	if f.app {
		st["applications"] = []map[string]any{{"appId": DefaultMediaReceiver, "sessionId": "sess-1", "transportId": "tr-1", "displayName": "Default Media Receiver"}}
	}
	return map[string]any{"type": "RECEIVER_STATUS", "requestId": 0, "status": st}
}

func (f *FakeReceiver) mediaStatus(reqID int, withMedia bool) map[string]any {
	if f.state == "IDLE" && f.idle == "" {
		return map[string]any{"type": "MEDIA_STATUS", "requestId": reqID, "status": []any{}}
	}
	e := map[string]any{"mediaSessionId": f.session, "playerState": f.state, "idleReason": f.idle, "currentTime": f.cur, "activeTrackIds": f.active,
		"volume": map[string]any{"level": f.volume, "muted": f.muted}}
	if withMedia && f.media != nil {
		e["media"] = f.media
	}
	return map[string]any{"type": "MEDIA_STATUS", "requestId": reqID, "status": []any{e}}
}

func (f *FakeReceiver) each(fn func(net.Conn)) {
	f.mu.Lock()
	cs := append([]net.Conn(nil), f.conns...)
	f.mu.Unlock()
	for _, c := range cs {
		fn(c)
	}
}

func (f *FakeReceiver) broadcastReceiver() {
	f.mu.Lock()
	st := f.receiverStatus()
	f.mu.Unlock()
	f.each(func(c net.Conn) { f.reply(c, "receiver-0", "*", nsReceiver, st) })
}

func (f *FakeReceiver) broadcastMedia(reqID int) {
	f.mu.Lock()
	st := f.mediaStatus(reqID, false)
	f.mu.Unlock()
	f.each(func(c net.Conn) { f.reply(c, "tr-1", "*", nsMedia, st) })
}

func (f *FakeReceiver) serve(c net.Conn) {
	defer c.Close()
	for {
		m, err := readFrame(c)
		if err != nil {
			return
		}
		f.mu.Lock()
		silent := f.silent
		f.mu.Unlock()
		if silent {
			continue
		}
		var p map[string]any
		json.Unmarshal([]byte(m.Payload), &p)
		typ, _ := p["type"].(string)
		reqID := 0
		if v, ok := p["requestId"].(float64); ok {
			reqID = int(v)
		}
		switch m.Namespace {
		case nsHeartbeat:
			if typ == "PING" {
				f.reply(c, "receiver-0", m.Source, nsHeartbeat, map[string]any{"type": "PONG"})
			}
		case nsReceiver:
			f.mu.Lock()
			switch typ {
			case "LAUNCH":
				f.app = true
			case "STOP":
				f.app, f.media, f.state, f.idle = false, nil, "IDLE", ""
			case "SET_VOLUME":
				v, _ := p["volume"].(map[string]any)
				if l, ok := v["level"].(float64); ok {
					f.volume = l
				}
				if mu, ok := v["muted"].(bool); ok {
					f.muted = mu
				}
			}
			f.mu.Unlock()
			if typ == "GET_STATUS" {
				f.mu.Lock()
				st := f.receiverStatus()
				f.mu.Unlock()
				f.reply(c, "receiver-0", m.Source, nsReceiver, st)
			} else {
				f.broadcastReceiver()
			}
		case nsMedia:
			f.media_(c, m, p, typ, reqID)
		}
	}
}

func (f *FakeReceiver) media_(c net.Conn, m message, p map[string]any, typ string, reqID int) {
	f.mu.Lock()
	switch typ {
	case "LOAD":
		if f.failLoad {
			f.failLoad = false
			f.mu.Unlock()
			f.reply(c, "tr-1", m.Source, nsMedia, map[string]any{"type": "LOAD_FAILED", "requestId": reqID})
			return
		}
		f.loads = append(f.loads, p)
		f.media, _ = p["media"].(map[string]any)
		f.cur, _ = p["currentTime"].(float64)
		f.state, f.idle, f.active = "PLAYING", "", nil
		if f.errLoad {
			f.errLoad = false
			f.state, f.idle = "IDLE", "ERROR"
		}
		f.session++
		st := f.mediaStatus(reqID, true)
		f.mu.Unlock()
		f.reply(c, "tr-1", m.Source, nsMedia, st)
		f.broadcastMedia(0)
		return
	case "PLAY":
		f.state = "PLAYING"
	case "PAUSE":
		f.state = "PAUSED"
	case "SEEK":
		f.cur, _ = p["currentTime"].(float64)
	case "EDIT_TRACKS_INFO":
		f.active = nil
		if ids, ok := p["activeTrackIds"].([]any); ok {
			for _, id := range ids {
				f.active = append(f.active, int(id.(float64)))
			}
		}
	}
	st := f.mediaStatus(reqID, typ == "GET_STATUS")
	f.mu.Unlock()
	f.reply(c, "tr-1", m.Source, nsMedia, st)
	if typ != "GET_STATUS" {
		f.broadcastMedia(0)
	}
}
