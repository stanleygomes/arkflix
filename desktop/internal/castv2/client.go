package castv2

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strconv"
	"sync"
	"time"
)

const (
	nsConnection = "urn:x-cast:com.google.cast.tp.connection"
	nsHeartbeat  = "urn:x-cast:com.google.cast.tp.heartbeat"
	nsReceiver   = "urn:x-cast:com.google.cast.receiver"
	nsMedia      = "urn:x-cast:com.google.cast.media"

	// DefaultMediaReceiver é o receptor padrão do Google: sem app registrado.
	DefaultMediaReceiver = "CC1AD845"
)

// vars pra o teste encurtar (heartbeat de 5 s e sem sinal em 15 s na vida real)
var (
	pingEvery   = 5 * time.Second
	readTimeout = 15 * time.Second
)

// Media é o que o receptor conta sobre o que está tocando.
type Media struct {
	State       string          `json:"state"` // IDLE, PLAYING, PAUSED, BUFFERING
	IdleReason  string          `json:"idleReason"`
	Time        float64         `json:"time"`
	At          int64           `json:"at"` // ms (unix) em que Time foi medido: a interface soma o que passou
	Duration    float64         `json:"duration"`
	ActiveTrack int             `json:"activeTrack"` // -1 = sem legenda
	CustomData  json.RawMessage `json:"customData,omitempty"`
	Title       string          `json:"title"`
	Subtitle    string          `json:"subtitle"`
	Poster      string          `json:"poster"`
	Tracks      []Track         `json:"tracks"`
	SessionID   int             `json:"-"`
}

// Track é uma legenda.
type Track struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Language string `json:"language"`
}

// Status é o estado inteiro da conexão (uma fonte de verdade, mandada a cada mudança).
type Status struct {
	Connected    bool    `json:"connected"`
	Reconnecting bool    `json:"reconnecting"`
	Ended        bool    `json:"ended"` // a sessão acabou de vez (parou, TV desligou, outro app)
	Device       string  `json:"device"`
	Volume       float64 `json:"volume"`
	Muted        bool    `json:"muted"`
	Media        *Media  `json:"media"`
}

// Load é um pedido de carregar mídia no receptor.
type Load struct {
	URL, ContentType string
	Duration         float64
	StartAt          float64
	Title, Subtitle  string
	Poster           string
	Tracks           []Track
	TrackURLs        map[int]string // legenda → url WebVTT
	CustomData       any
}

// Client é uma conexão com um Chromecast: heartbeat, reconexão sozinha e o
// estado vindo só do que o receptor manda.
type Client struct {
	dev      Device
	onStatus func(Status)
	dial     func(ctx context.Context, addr string) (net.Conn, error)

	mu        sync.Mutex
	conn      net.Conn
	wmu       sync.Mutex
	transport string // id do app no receptor (destino das mensagens de mídia)
	appSess   string
	st        Status
	reqID     int
	pending   map[int]chan error
	closed    bool
	launched  bool
	ping, rto time.Duration
	cancel    context.CancelFunc
}

// Dial conecta, abre (ou reaproveita) o Default Media Receiver e fica
// cuidando da conexão em segundo plano até Close ou até a sessão acabar.
func Dial(ctx context.Context, dev Device, onStatus func(Status)) (*Client, error) {
	c := &Client{dev: dev, onStatus: onStatus, ping: pingEvery, rto: readTimeout, pending: map[int]chan error{},
		dial: func(ctx context.Context, addr string) (net.Conn, error) {
			d := tls.Dialer{NetDialer: &net.Dialer{Timeout: 8 * time.Second}, Config: &tls.Config{InsecureSkipVerify: true}} // o Chromecast usa certificado próprio
			return d.DialContext(ctx, "tcp", addr)
		}}
	c.st.Device = dev.Name
	ctx, c.cancel = context.WithCancel(context.Background())
	first := make(chan error, 1)
	go c.supervise(ctx, true, first)
	select {
	case err := <-first:
		if err != nil {
			c.Close()
			return nil, err
		}
		return c, nil
	case <-time.After(20 * time.Second):
		c.Close()
		return nil, errors.New("o Chromecast não respondeu")
	}
}

func (c *Client) addr() string { return net.JoinHostPort(c.dev.Host, strconv.Itoa(c.dev.Port)) }

// supervise: uma sessão por vez; se cair, tenta de novo com espera crescente.
func (c *Client) supervise(ctx context.Context, firstTime bool, first chan<- error) {
	wait := time.Second
	for {
		err := c.session(ctx, firstTime, first)
		first = nil
		if ctx.Err() != nil || c.isClosed() {
			return
		}
		if errors.Is(err, errSessionEnded) {
			c.update(func(s *Status) { *s = Status{Ended: true, Device: s.Device} })
			return
		}
		firstTime = false
		c.update(func(s *Status) { s.Connected, s.Reconnecting = false, true })
		select {
		case <-time.After(wait):
		case <-ctx.Done():
			return
		}
		if wait < 10*time.Second {
			wait *= 2
		}
	}
}

var errSessionEnded = errors.New("castv2: sessão encerrada")

func (c *Client) session(ctx context.Context, firstTime bool, first chan<- error) error {
	conn, err := c.dial(ctx, c.addr())
	if err != nil {
		if first != nil {
			first <- fmt.Errorf("não achei o Chromecast: %w", err)
		}
		return err
	}
	c.mu.Lock()
	c.conn = conn
	c.transport = ""
	c.mu.Unlock()
	defer conn.Close()
	stop := make(chan struct{})
	defer close(stop)
	go c.heartbeat(conn, stop)

	c.send(conn, "sender-0", "receiver-0", nsConnection, map[string]any{"type": "CONNECT"})
	c.send(conn, "sender-0", "receiver-0", nsReceiver, map[string]any{"type": "GET_STATUS", "requestId": c.next()})
	ready := false
	for {
		conn.SetReadDeadline(time.Now().Add(c.rto))
		m, err := readFrame(conn)
		if err != nil {
			if first != nil && !ready {
				first <- fmt.Errorf("o Chromecast fechou a conexão: %w", err)
			}
			return err
		}
		var h struct {
			Type string `json:"type"`
		}
		json.Unmarshal([]byte(m.Payload), &h)
		switch m.Namespace {
		case nsHeartbeat:
			if h.Type == "PING" {
				c.send(conn, "sender-0", m.Source, nsHeartbeat, map[string]any{"type": "PONG"})
			}
		case nsConnection:
			if h.Type == "CLOSE" && m.Source != "receiver-0" {
				return errSessionEnded // o app do receptor fechou
			}
		case nsReceiver:
			done, err := c.onReceiver(conn, m.Payload, firstTime, ready)
			if err != nil {
				if first != nil && !ready {
					first <- err
				}
				return err
			}
			if done && !ready {
				ready = true
				if first != nil {
					first <- nil
				}
			}
		case nsMedia:
			c.onMedia(m.Payload)
		}
	}
}

type recvStatus struct {
	Status struct {
		Applications []struct {
			AppID       string `json:"appId"`
			SessionID   string `json:"sessionId"`
			TransportID string `json:"transportId"`
		} `json:"applications"`
		Volume struct {
			Level float64 `json:"level"`
			Muted bool    `json:"muted"`
		} `json:"volume"`
	} `json:"status"`
}

// onReceiver acompanha RECEIVER_STATUS: abre o Default Media Receiver (só na
// primeira vez) ou volta pro que já estava aberto. done = pronto pra mídia.
func (c *Client) onReceiver(conn net.Conn, payload string, firstTime, ready bool) (bool, error) {
	var rs recvStatus
	var t struct {
		Type string `json:"type"`
	}
	json.Unmarshal([]byte(payload), &t)
	if t.Type != "RECEIVER_STATUS" || json.Unmarshal([]byte(payload), &rs) != nil {
		return false, nil
	}
	c.update(func(s *Status) { s.Volume, s.Muted = rs.Status.Volume.Level, rs.Status.Volume.Muted })
	for _, a := range rs.Status.Applications {
		if a.AppID != DefaultMediaReceiver {
			continue
		}
		c.mu.Lock()
		have := c.transport == a.TransportID
		c.transport, c.appSess = a.TransportID, a.SessionID
		c.mu.Unlock()
		if !have {
			c.send(conn, "sender-0", a.TransportID, nsConnection, map[string]any{"type": "CONNECT"})
			c.send(conn, "sender-0", a.TransportID, nsMedia, map[string]any{"type": "GET_STATUS", "requestId": c.next()})
			c.update(func(s *Status) { s.Connected, s.Reconnecting = true, false })
		}
		return true, nil
	}
	// o app do Cast sumiu do receptor
	c.mu.Lock()
	had := c.transport != ""
	c.mu.Unlock()
	if had || (!firstTime && ready) {
		return false, errSessionEnded // outro app tomou a TV, ou ela desligou
	}
	if !ready && firstTime && !c.wasLaunched() {
		c.markLaunched()
		c.send(conn, "sender-0", "receiver-0", nsReceiver, map[string]any{"type": "LAUNCH", "appId": DefaultMediaReceiver, "requestId": c.next()})
	}
	if !ready && !firstTime {
		return false, errSessionEnded
	}
	return false, nil
}

func (c *Client) wasLaunched() bool { c.mu.Lock(); defer c.mu.Unlock(); return c.launched }
func (c *Client) markLaunched()     { c.mu.Lock(); c.launched = true; c.mu.Unlock() }

type mediaStatus struct {
	Type   string `json:"type"`
	Status []struct {
		MediaSessionID int     `json:"mediaSessionId"`
		PlayerState    string  `json:"playerState"`
		IdleReason     string  `json:"idleReason"`
		CurrentTime    float64 `json:"currentTime"`
		ActiveTrackIDs []int   `json:"activeTrackIds"`
		Volume         *struct {
			Level float64 `json:"level"`
			Muted bool    `json:"muted"`
		} `json:"volume"`
		Media *struct {
			Duration   float64         `json:"duration"`
			ContentID  string          `json:"contentId"`
			CustomData json.RawMessage `json:"customData"`
			Metadata   struct {
				Title    string `json:"title"`
				Subtitle string `json:"subtitle"`
				Images   []struct {
					URL string `json:"url"`
				} `json:"images"`
			} `json:"metadata"`
			Tracks []struct {
				TrackID  int    `json:"trackId"`
				Type     string `json:"type"`
				Name     string `json:"name"`
				Language string `json:"language"`
			} `json:"tracks"`
		} `json:"media"`
	} `json:"status"`
	RequestID int `json:"requestId"`
}

func (c *Client) onMedia(payload string) {
	var ms mediaStatus
	if json.Unmarshal([]byte(payload), &ms) != nil {
		return
	}
	switch ms.Type {
	case "LOAD_FAILED", "LOAD_CANCELLED", "INVALID_REQUEST", "INVALID_PLAYER_STATE":
		c.resolve(ms.RequestID, fmt.Errorf("o Chromecast não abriu o vídeo (%s)", ms.Type))
		return
	case "MEDIA_STATUS":
	default:
		return
	}
	if len(ms.Status) == 0 {
		c.update(func(s *Status) { s.Media = nil })
		return
	}
	e := ms.Status[0]
	c.update(func(s *Status) {
		m := Media{State: e.PlayerState, IdleReason: e.IdleReason, Time: e.CurrentTime, At: time.Now().UnixMilli(), ActiveTrack: -1, SessionID: e.MediaSessionID}
		if len(e.ActiveTrackIDs) > 0 {
			m.ActiveTrack = e.ActiveTrackIDs[0]
		}
		if s.Media != nil && e.Media == nil { // o receptor só manda a mídia na 1ª vez
			prev := *s.Media
			m.Duration, m.CustomData, m.Title, m.Subtitle, m.Poster, m.Tracks = prev.Duration, prev.CustomData, prev.Title, prev.Subtitle, prev.Poster, prev.Tracks
		}
		if e.Media != nil {
			m.Duration, m.CustomData = e.Media.Duration, e.Media.CustomData
			m.Title, m.Subtitle = e.Media.Metadata.Title, e.Media.Metadata.Subtitle
			if len(e.Media.Metadata.Images) > 0 {
				m.Poster = e.Media.Metadata.Images[0].URL
			}
			for _, t := range e.Media.Tracks {
				if t.Type == "TEXT" {
					m.Tracks = append(m.Tracks, Track{ID: t.TrackID, Name: t.Name, Language: t.Language})
				}
			}
		}
		if e.Volume != nil {
			s.Volume, s.Muted = e.Volume.Level, e.Volume.Muted
		}
		if m.State == "IDLE" && m.IdleReason == "" {
			s.Media = nil // nada tocando
			return
		}
		s.Media = &m
	})
	if ms.RequestID != 0 {
		c.resolve(ms.RequestID, nil)
	}
}

func (c *Client) heartbeat(conn net.Conn, stop <-chan struct{}) {
	t := time.NewTicker(c.ping)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			if c.send(conn, "sender-0", "receiver-0", nsHeartbeat, map[string]any{"type": "PING"}) != nil {
				conn.Close()
				return
			}
			c.mu.Lock()
			tr := c.transport
			c.mu.Unlock()
			if tr != "" { // atualiza o tempo (e confirma o estado) de vez em quando
				c.send(conn, "sender-0", tr, nsMedia, map[string]any{"type": "GET_STATUS", "requestId": c.next()})
			}
		}
	}
}

func (c *Client) isClosed() bool { c.mu.Lock(); defer c.mu.Unlock(); return c.closed }

func (c *Client) next() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.reqID++
	return c.reqID
}

func (c *Client) send(conn net.Conn, src, dst, ns string, v any) error {
	raw, _ := json.Marshal(v)
	c.wmu.Lock()
	defer c.wmu.Unlock()
	conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return writeFrame(conn, message{Source: src, Dest: dst, Namespace: ns, Payload: string(raw)})
}

func (c *Client) update(fn func(*Status)) {
	c.mu.Lock()
	fn(&c.st)
	st := c.st
	if st.Media != nil {
		m := *st.Media
		st.Media = &m
	}
	cb := c.onStatus
	closed := c.closed
	c.mu.Unlock()
	if cb != nil && !closed {
		cb(st)
	}
}

// Status é o último estado conhecido.
func (c *Client) Status() Status {
	c.mu.Lock()
	defer c.mu.Unlock()
	st := c.st
	if st.Media != nil {
		m := *st.Media
		st.Media = &m
	}
	return st
}

func (c *Client) resolve(id int, err error) {
	c.mu.Lock()
	ch := c.pending[id]
	delete(c.pending, id)
	c.mu.Unlock()
	if ch != nil {
		ch <- err
	}
}

func (c *Client) media(v map[string]any) error {
	c.mu.Lock()
	conn, tr := c.conn, c.transport
	c.mu.Unlock()
	if conn == nil || tr == "" || !c.Status().Connected {
		return errors.New("reconectando ao Chromecast")
	}
	return c.send(conn, "sender-0", tr, nsMedia, v)
}

func (c *Client) mediaSession() int {
	if m := c.Status().Media; m != nil {
		return m.SessionID
	}
	return 0
}

// Load abre uma mídia e espera o receptor confirmar (ou recusar).
func (c *Client) Load(l Load) error {
	id := c.next()
	ch := make(chan error, 1)
	c.mu.Lock()
	c.pending[id] = ch
	c.mu.Unlock()
	md := map[string]any{"metadataType": 0, "title": l.Title, "subtitle": l.Subtitle}
	if l.Poster != "" {
		md["images"] = []map[string]string{{"url": l.Poster}}
	}
	media := map[string]any{"contentId": l.URL, "contentType": l.ContentType, "streamType": "BUFFERED", "metadata": md, "customData": l.CustomData}
	if l.Duration > 0 {
		media["duration"] = l.Duration
	}
	var tracks []map[string]any
	for _, t := range l.Tracks {
		tracks = append(tracks, map[string]any{"trackId": t.ID, "type": "TEXT", "trackContentId": l.TrackURLs[t.ID], "trackContentType": "text/vtt",
			"subtype": "SUBTITLES", "name": t.Name, "language": t.Language})
	}
	if tracks != nil {
		media["tracks"] = tracks
	}
	err := c.media(map[string]any{"type": "LOAD", "requestId": id, "autoplay": true, "currentTime": l.StartAt, "media": media})
	if err != nil {
		return err
	}
	select {
	case err := <-ch:
		return err
	case <-time.After(30 * time.Second):
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return errors.New("o Chromecast demorou demais pra abrir o vídeo")
	}
}

func (c *Client) cmd(typ string, extra map[string]any) error {
	v := map[string]any{"type": typ, "requestId": c.next(), "mediaSessionId": c.mediaSession()}
	for k, e := range extra {
		v[k] = e
	}
	return c.media(v)
}

func (c *Client) Play() error  { return c.cmd("PLAY", nil) }
func (c *Client) Pause() error { return c.cmd("PAUSE", nil) }

// Seek leva pro ponto (em segundos).
func (c *Client) Seek(t float64) error { return c.cmd("SEEK", map[string]any{"currentTime": t}) }

// Track escolhe a legenda (-1 = nenhuma).
func (c *Client) Track(id int) error {
	ids := []int{}
	if id >= 0 {
		ids = []int{id}
	}
	return c.cmd("EDIT_TRACKS_INFO", map[string]any{"activeTrackIds": ids})
}

func (c *Client) setVolume(v map[string]any) error {
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn == nil {
		return errors.New("reconectando ao Chromecast")
	}
	return c.send(conn, "sender-0", "receiver-0", nsReceiver, map[string]any{"type": "SET_VOLUME", "requestId": c.next(), "volume": v})
}

func (c *Client) Volume(level float64) error {
	return c.setVolume(map[string]any{"level": level, "muted": false})
}
func (c *Client) Mute(m bool) error { return c.setVolume(map[string]any{"muted": m}) }

// Stop para a mídia, fecha o app no receptor e a conexão.
func (c *Client) Stop() error {
	c.mu.Lock()
	conn, sess := c.conn, c.appSess
	c.mu.Unlock()
	var err error
	if conn != nil && sess != "" {
		err = c.send(conn, "sender-0", "receiver-0", nsReceiver, map[string]any{"type": "STOP", "sessionId": sess, "requestId": c.next()})
	}
	c.update(func(s *Status) { *s = Status{Ended: true, Device: s.Device} })
	c.Close()
	return err
}

// Close larga a conexão sem fechar o app no receptor (a mídia segue tocando).
func (c *Client) Close() {
	c.mu.Lock()
	c.closed = true
	conn := c.conn
	cancel := c.cancel
	c.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	if conn != nil {
		conn.Close()
	}
}
