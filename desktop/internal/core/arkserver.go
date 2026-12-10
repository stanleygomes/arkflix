package core

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/stanleygomes/arkflix/desktop/internal/arkserver"
	"github.com/stanleygomes/arkflix/desktop/internal/jellyfin"
)

// arkflix-server: quando a conta do Jellyfin do perfil (ou o servidor RomM)
// aponta pra um arkflix-server, o app ganha as listas do usuário do servidor
// (o desktop só consome: administrar é no web). Nada novo é guardado:
// entra com o token que já existe e o resultado do /info fica só na memória.

var errNoArk = errors.New("nenhum servidor arkflix ligado a este perfil")

// arkTTL: quanto tempo vale a resposta do /info (falha vale menos).
const (
	arkTTL     = 10 * time.Minute
	arkFailTTL = time.Minute
)

type arkProbe struct {
	at   time.Time
	info arkserver.Info
	ok   bool
}

type arkState struct {
	mu     sync.Mutex
	probes map[string]arkProbe // por endereço do servidor
	http   *http.Client
}

func newArkState() *arkState {
	return &arkState{probes: map[string]arkProbe{}, http: &http.Client{Timeout: 10 * time.Second}}
}

// probe lê o /info do endereço (em cache; force busca de novo).
func (s *Service) arkProbe(base string, force bool) (arkserver.Info, bool) {
	s.ark.mu.Lock()
	p, cached := s.ark.probes[base]
	s.ark.mu.Unlock()
	ttl := arkFailTTL
	if p.ok {
		ttl = arkTTL
	}
	if cached && !force && time.Since(p.at) < ttl {
		return p.info, p.ok
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	info, err := arkserver.GetInfo(ctx, s.ark.http, base)
	p = arkProbe{at: time.Now(), info: info, ok: err == nil}
	s.ark.mu.Lock()
	s.ark.probes[base] = p
	s.ark.mu.Unlock()
	return p.info, p.ok
}

// arkDetect confere um servidor recém-ligado (em segundo plano).
func (s *Service) arkDetect(base string) {
	if base != "" {
		go s.arkProbe(base, true)
	}
}

type arkConn struct {
	client *arkserver.Client
	info   arkserver.Info
	source string // jellyfin ou romm
}

// arkConn: o servidor arkflix do perfil em uso. Primeiro a conta do Jellyfin
// do perfil; sem ela (ou se não for arkflix), o servidor RomM do app.
func (s *Service) arkConn() (arkConn, error) {
	if l := s.watchLinkOf(s.cur().id); l != nil {
		if info, ok := s.arkProbe(l.Base, false); ok {
			return arkConn{client: &arkserver.Client{Base: l.Base, Token: l.Token, Jellyfin: true}, info: info, source: "jellyfin"}, nil
		}
	}
	if conn, _ := s.remote.snapshot(); conn != nil {
		if info, ok := s.arkProbe(conn.Base, false); ok {
			return arkConn{client: &arkserver.Client{Base: conn.Base, Token: conn.Token}, info: info, source: "romm"}, nil
		}
	}
	return arkConn{}, errNoArk
}

// arkRomM: o servidor RomM do app é este arkflix (os jogos têm o mesmo rid).
func (s *Service) arkRomM(c arkConn) bool {
	conn, _ := s.remote.snapshot()
	return conn != nil && sameBase(conn.Base, c.client.Base)
}

func arkCtx() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), 30*time.Second)
}

// ArkInfo é o que a interface sabe do servidor arkflix do perfil.
type ArkInfo struct {
	Found    bool     `json:"found"`
	Name     string   `json:"name"`
	Version  string   `json:"version"`
	Base     string   `json:"base"`
	Writable bool     `json:"writable"`
	Features []string `json:"features"`
	Source   string   `json:"source"` // jellyfin ou romm: de qual conta veio
	User     string   `json:"user"`
	// Admin: a conta é admin do servidor e o perfil é adulto (o painel aparece).
	Admin bool `json:"admin"`
	// Lists: o servidor tem listas; Videos/Games: dá pra pôr filmes (conta do
	// Jellyfin no servidor) e jogos (o RomM do app é este servidor).
	Lists  bool   `json:"lists"`
	Videos bool   `json:"videos"`
	Games  bool   `json:"games"`
	Error  string `json:"error,omitempty"`
}

// ArkServer diz se o perfil em uso tem um arkflix-server e o que dá pra fazer.
func (s *Service) ArkServer() ArkInfo {
	c, err := s.arkConn()
	if err != nil {
		return ArkInfo{Features: []string{}}
	}
	if info, ok := s.arkProbe(c.client.Base, true); ok {
		c.info = info // gravável muda sem o app saber
	}
	out := ArkInfo{Found: true, Name: c.info.Name, Version: c.info.Version, Base: c.client.Base, Writable: c.info.Writable,
		Features: c.info.Features, Source: c.source, Lists: c.info.Has("lists"), Videos: c.source == "jellyfin", Games: s.arkRomM(c)}
	if out.Features == nil {
		out.Features = []string{}
	}
	ctx, cancel := arkCtx()
	defer cancel()
	me, err := c.client.Me(ctx)
	if err != nil {
		out.Error = err.Error()
		return out
	}
	out.User, out.Admin = me.Name, me.Admin && s.adult() == nil && c.info.Has("admin")
	return out
}

// ArkList é uma lista do servidor como a interface mostra: os filmes e
// séries viram WatchItem (abrem a página do título) e os jogos, ids da
// biblioteca (o perfil infantil só vê os liberados).
type ArkList struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Count     int         `json:"count"`
	Kinds     []string    `json:"kinds"`
	UpdatedAt time.Time   `json:"updatedAt"`
	Videos    []WatchItem `json:"videos"`
	Games     []string    `json:"games"`
	// Has: o item perguntado (ArkListsFor) está na lista.
	Has bool `json:"has"`
}

// arkRef: o id do item no servidor. kind "watch" = filme/série/episódio (o id
// do Jellyfin é o do servidor); "game" = jogo da biblioteca que está no RomM
// do servidor ("rom:<rid>").
func (s *Service) arkRef(c arkConn, kind, id string) (string, error) {
	switch kind {
	case "watch":
		if c.source != "jellyfin" {
			return "", errNoWatch
		}
		if id == "" {
			return "", errors.New("item inválido")
		}
		return id, nil
	case "game":
		if !s.arkRomM(c) {
			return "", errors.New("o servidor RomM ligado não é este servidor arkflix")
		}
		e, _, err := s.find(id)
		if err != nil {
			return "", err
		}
		if e.romID <= 0 {
			return "", errors.New("este jogo não está no servidor")
		}
		return "rom:" + strconv.Itoa(e.romID), nil
	}
	return "", errors.New("tipo desconhecido")
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

var arkImage = regexp.MustCompile(`^/api/v1/items/[A-Za-z0-9_-]+/image$`)

var arkVideoTypes = map[string]string{"movie": "Movie", "series": "Series", "episode": "Episode"}

func (s *Service) arkView(c arkConn, l arkserver.List, games map[int]string) ArkList {
	out := ArkList{ID: l.ID, Name: l.Name, Count: l.Count, Kinds: l.Kinds, UpdatedAt: l.UpdatedAt, Videos: []WatchItem{}, Games: []string{}}
	if out.Kinds == nil {
		out.Kinds = []string{}
	}
	base := ""
	if c.source == "jellyfin" {
		base = s.proxyBase()
	}
	for _, it := range l.Items {
		if t, ok := arkVideoTypes[it.Kind]; ok && c.source == "jellyfin" {
			v := WatchItem{Item: jellyfin.Item{ID: it.ID, Type: t, Name: it.Name, Year: it.Year, SeriesName: it.SeriesName, Genres: []string{}}}
			if base != "" && arkImage.MatchString(it.Image) {
				v.Poster = base + it.Image + "?maxWidth=360"
				v.Thumb = v.Poster
			}
			out.Videos = append(out.Videos, v)
		}
		if id, ok := games[it.RID]; ok && it.Kind == "rom" {
			out.Games = append(out.Games, id)
		}
	}
	return out
}

// arkGames: rid do RomM -> id da biblioteca, só o que o perfil pode ver.
func (s *Service) arkGames(c arkConn) map[int]string {
	out := map[int]string{}
	if !s.arkRomM(c) {
		return out
	}
	u := s.cur()
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, e := range s.entries {
		if e.romID > 0 && u.allows(e) {
			out[e.romID] = e.game.ID
		}
	}
	return out
}

func (s *Service) arkLists() (arkConn, error) {
	c, err := s.arkConn()
	if err == nil && !c.info.Has("lists") {
		err = errors.New("este servidor não tem listas")
	}
	return c, err
}

// arkDetails busca as listas com os itens (em paralelo).
func (s *Service) arkDetails(ctx context.Context, c arkConn) ([]arkserver.List, error) {
	lists, err := c.client.Lists(ctx)
	if err != nil {
		return nil, err
	}
	var (
		wg    sync.WaitGroup
		mu    sync.Mutex
		first error
	)
	for i := range lists {
		wg.Go(func() {
			full, err := c.client.List(ctx, lists[i].ID)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				first = cmpErr(first, err)
				return
			}
			lists[i] = full
		})
	}
	wg.Wait()
	return lists, first
}

func cmpErr(a, b error) error {
	if a != nil {
		return a
	}
	return b
}

// ArkLists são as listas do usuário do servidor, com os itens.
func (s *Service) ArkLists() ([]ArkList, error) {
	c, err := s.arkLists()
	if err != nil {
		return nil, err
	}
	ctx, cancel := arkCtx()
	defer cancel()
	lists, err := s.arkDetails(ctx, c)
	if err != nil {
		return nil, err
	}
	games := s.arkGames(c)
	out := make([]ArkList, 0, len(lists))
	for _, l := range lists {
		out = append(out, s.arkView(c, l, games))
	}
	return out, nil
}

// ArkList é uma lista com os itens.
func (s *Service) ArkList(id string) (ArkList, error) {
	c, err := s.arkLists()
	if err != nil {
		return ArkList{}, err
	}
	ctx, cancel := arkCtx()
	defer cancel()
	l, err := c.client.List(ctx, id)
	if err != nil {
		return ArkList{}, err
	}
	return s.arkView(c, l, s.arkGames(c)), nil
}

// arkWrite: listas só mudam no perfil adulto (o infantil só vê).
func (s *Service) arkWrite() (arkConn, error) {
	if err := s.adult(); err != nil {
		return arkConn{}, err
	}
	return s.arkLists()
}

// ArkCreateList cria uma lista vazia no servidor.
func (s *Service) ArkCreateList(name string) (ArkList, error) {
	c, err := s.arkWrite()
	if err != nil {
		return ArkList{}, err
	}
	if name = strings.TrimSpace(name); name == "" {
		return ArkList{}, errors.New("dê um nome à lista")
	}
	ctx, cancel := arkCtx()
	defer cancel()
	l, err := c.client.CreateList(ctx, name)
	return s.arkView(c, l, nil), err
}

// ArkRenameList troca o nome de uma lista.
func (s *Service) ArkRenameList(id, name string) (ArkList, error) {
	c, err := s.arkWrite()
	if err != nil {
		return ArkList{}, err
	}
	if name = strings.TrimSpace(name); name == "" {
		return ArkList{}, errors.New("dê um nome à lista")
	}
	ctx, cancel := arkCtx()
	defer cancel()
	l, err := c.client.RenameList(ctx, id, name)
	return s.arkView(c, l, nil), err
}

// ArkDeleteList apaga uma lista (os itens continuam no servidor).
func (s *Service) ArkDeleteList(id string) error {
	c, err := s.arkWrite()
	if err != nil {
		return err
	}
	ctx, cancel := arkCtx()
	defer cancel()
	return c.client.DeleteList(ctx, id)
}

// arkMatch: o item da lista é o pedido (id do servidor ou rom:<rid>).
func arkMatch(it arkserver.Item, ref string) bool {
	if rid, ok := strings.CutPrefix(ref, "rom:"); ok {
		return it.Kind == "rom" && strconv.Itoa(it.RID) == rid
	}
	return it.ID == ref
}

// ArkListsFor são as listas com Has marcado pro item (kind watch ou game).
func (s *Service) ArkListsFor(kind, id string) ([]ArkList, error) {
	c, err := s.arkLists()
	if err != nil {
		return nil, err
	}
	ref, err := s.arkRef(c, kind, id)
	if err != nil {
		return nil, err
	}
	ctx, cancel := arkCtx()
	defer cancel()
	lists, err := s.arkDetails(ctx, c)
	if err != nil {
		return nil, err
	}
	out := make([]ArkList, 0, len(lists))
	for _, l := range lists {
		v := s.arkView(c, arkserver.List{ID: l.ID, Name: l.Name, Count: l.Count, Kinds: l.Kinds, UpdatedAt: l.UpdatedAt}, nil)
		v.Has = slices.ContainsFunc(l.Items, func(it arkserver.Item) bool { return arkMatch(it, ref) })
		out = append(out, v)
	}
	return out, nil
}

// ArkSetInList põe ou tira um filme/série/episódio (kind watch) ou jogo (kind
// game) da lista.
func (s *Service) ArkSetInList(list, kind, id string, in bool) error {
	c, err := s.arkWrite()
	if err != nil {
		return err
	}
	ref, err := s.arkRef(c, kind, id)
	if err != nil {
		return err
	}
	ctx, cancel := arkCtx()
	defer cancel()
	if in {
		_, err := c.client.AddToList(ctx, list, ref)
		return err
	}
	l, err := c.client.List(ctx, list)
	if err != nil {
		return err
	}
	for _, it := range l.Items {
		if arkMatch(it, ref) {
			return c.client.RemoveFromList(ctx, list, it.ID)
		}
	}
	return nil
}

// withPrefix completa o endereço de um serviço quando o servidor é um
// arkflix-server: quem digita só o endereço dele (https://host, ou https://host
// com um caminho de proxy) cai em <raiz>/cinema, /games ou /music. Servidor que
// não é arkflix (Jellyfin, RomM e Navidrome de verdade) segue como veio.
func (s *Service) withPrefix(host, prefix string) string {
	base, err := jellyfin.NormalizeBase(host)
	if err != nil {
		return host
	}
	root := arkserver.Root(base)
	if _, ok := s.arkProbe(root, true); !ok {
		return host
	}
	return root + prefix
}
