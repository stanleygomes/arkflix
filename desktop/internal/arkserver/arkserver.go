// Package arkserver fala com a API própria do arkflix-server (/api/v1):
// descobrir se o servidor é um arkflix-server, administrar (estado, scan,
// usuários, envio de arquivos, esconder itens) e as listas do usuário. Não
// guarda nada: entra com o token que o app já tem (o do Jellyfin do perfil
// ou o token de dispositivo do RomM).
package arkserver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Product é o que /info devolve num arkflix-server.
const Product = "arkflix-server"

const prefix = "/api/v1"

// Root é a raiz do servidor (onde mora /api/v1). Quem cadastrou o
// endereço de um serviço (https://host/cinema, /games, /music) cai na raiz.
func Root(base string) string {
	base = strings.TrimRight(base, "/")
	for _, svc := range []string{"/cinema", "/games", "/music"} {
		if len(base) >= len(svc) && strings.EqualFold(base[len(base)-len(svc):], svc) {
			return strings.TrimRight(base[:len(base)-len(svc)], "/")
		}
	}
	return base
}

var (
	ErrAuth      = errors.New("o servidor arkflix recusou o acesso: vincule a conta de novo")
	ErrForbidden = errors.New("só um administrador do servidor pode fazer isso")
)

// Error é um erro com a mensagem do servidor (status HTTP + texto).
type Error struct {
	Status  int
	Message string
}

func (e *Error) Error() string { return e.Message }

// Info é o /info público.
type Info struct {
	Product  string   `json:"product"`
	Name     string   `json:"name"`
	Version  string   `json:"version"`
	Writable bool     `json:"writable"`
	Features []string `json:"features"`
}

// Has diz se o servidor anuncia o recurso ("admin", "lists", "upload"...).
func (i Info) Has(feature string) bool {
	for _, f := range i.Features {
		if f == feature {
			return true
		}
	}
	return false
}

// User é um usuário do servidor.
type User struct {
	ID        string    `json:"id"`
	RID       int       `json:"rid"`
	Name      string    `json:"name"`
	Admin     bool      `json:"admin"`
	CreatedAt time.Time `json:"createdAt"`
	LastLogin time.Time `json:"lastLogin"`
}

// Item é um item de lista.
type Item struct {
	ID         string `json:"id"`
	RID        int    `json:"rid"`
	Kind       string `json:"kind"` // movie, series, episode, rom, album, track
	Name       string `json:"name"`
	Year       int    `json:"year"`
	Platform   string `json:"platform,omitempty"`
	SeriesName string `json:"seriesName,omitempty"`
	Image      string `json:"image"`
}

// List é uma lista do usuário (Items só no detalhe).
type List struct {
	ID        string    `json:"id"`
	RID       int       `json:"rid"`
	Name      string    `json:"name"`
	Count     int       `json:"count"`
	Kinds     []string  `json:"kinds"`
	UpdatedAt time.Time `json:"updatedAt"`
	Cover     string    `json:"cover"`
	Items     []Item    `json:"items,omitempty"`
}

// Client chama a API com o token do app.
type Client struct {
	Base  string
	Token string
	// Jellyfin: o token é do Jellyfin (X-Emby-Token); senão, Bearer (RomM).
	Jellyfin bool
	HTTP     *http.Client
}

func (c *Client) http() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{Timeout: 0} // envio grande: o prazo vem do ctx
}

// GetInfo lê o /info público (sem login).
func GetInfo(ctx context.Context, hc *http.Client, base string) (Info, error) {
	if hc == nil {
		hc = &http.Client{Timeout: 10 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, Root(base)+prefix+"/info", nil)
	if err != nil {
		return Info{}, err
	}
	resp, err := hc.Do(req)
	if err != nil {
		return Info{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Info{}, fmt.Errorf("sem API do arkflix (%d)", resp.StatusCode)
	}
	var info Info
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&info); err != nil {
		return Info{}, err
	}
	if info.Product != Product {
		return Info{}, errors.New("não é um arkflix-server")
	}
	return info, nil
}

func (c *Client) auth(req *http.Request) {
	if c.Jellyfin {
		req.Header.Set("X-Emby-Token", c.Token)
	} else {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
}

func (c *Client) send(ctx context.Context, method, p string, body io.Reader, ctype string, out any) error {
	req, err := http.NewRequestWithContext(ctx, method, Root(c.Base)+prefix+p, body)
	if err != nil {
		return err
	}
	if ctype != "" {
		req.Header.Set("Content-Type", ctype)
	}
	req.Header.Set("Accept", "application/json")
	c.auth(req)
	resp, err := c.http().Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("servidor fora do ar? %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		var e struct {
			Error string `json:"error"`
		}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		json.Unmarshal(raw, &e)
		switch {
		case resp.StatusCode == http.StatusUnauthorized:
			return ErrAuth
		case resp.StatusCode == http.StatusForbidden && e.Error == "":
			return ErrForbidden
		case e.Error == "":
			e.Error = fmt.Sprintf("o servidor respondeu %d", resp.StatusCode)
		}
		return &Error{Status: resp.StatusCode, Message: e.Error}
	}
	if out == nil {
		io.Copy(io.Discard, resp.Body)
		return nil
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func (c *Client) call(ctx context.Context, method, p string, in, out any) error {
	var body io.Reader
	ctype := ""
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body, ctype = bytes.NewReader(raw), "application/json"
	}
	return c.send(ctx, method, p, body, ctype, out)
}

func esc(id string) string { return url.PathEscape(id) }

// Me é o usuário dono do token.
func (c *Client) Me(ctx context.Context) (User, error) {
	var u User
	return u, c.call(ctx, http.MethodGet, "/me", nil, &u)
}

// Lists são as listas do usuário (sem os itens).
func (c *Client) Lists(ctx context.Context) ([]List, error) {
	var out []List
	return out, c.call(ctx, http.MethodGet, "/lists", nil, &out)
}

// List é uma lista com os itens.
func (c *Client) List(ctx context.Context, id string) (List, error) {
	var l List
	return l, c.call(ctx, http.MethodGet, "/lists/"+esc(id), nil, &l)
}

// CreateList cria uma lista vazia.
func (c *Client) CreateList(ctx context.Context, name string) (List, error) {
	var l List
	return l, c.call(ctx, http.MethodPost, "/lists", map[string]string{"name": name}, &l)
}

// RenameList troca o nome.
func (c *Client) RenameList(ctx context.Context, id, name string) (List, error) {
	var l List
	return l, c.call(ctx, http.MethodPatch, "/lists/"+esc(id), map[string]string{"name": name}, &l)
}

// DeleteList apaga a lista (os itens continuam no servidor).
func (c *Client) DeleteList(ctx context.Context, id string) error {
	return c.call(ctx, http.MethodDelete, "/lists/"+esc(id), nil, nil)
}

// AddToList põe itens ("32hex" ou "rom:<rid>"); repetido é ignorado.
func (c *Client) AddToList(ctx context.Context, id string, items ...string) (List, error) {
	var l List
	return l, c.call(ctx, http.MethodPost, "/lists/"+esc(id)+"/items", map[string][]string{"ids": items}, &l)
}

// RemoveFromList tira um item da lista.
func (c *Client) RemoveFromList(ctx context.Context, id, item string) error {
	return c.call(ctx, http.MethodDelete, "/lists/"+esc(id)+"/items/"+esc(item), nil, nil)
}

// CastLink é o que o servidor devolve pra mandar um item pro Chromecast: token
// curto, só leitura e só daquele item, com caminhos relativos ao /cinema.
type CastLink struct {
	Token       string `json:"token"`
	Mode        string `json:"mode"` // direct ou hls
	ContentType string `json:"contentType"`
	MediaPath   string `json:"mediaPath"`
	PosterPath  string `json:"posterPath"`
	Subtitles   []struct {
		Index    int    `json:"index"`
		Language string `json:"language"`
		Title    string `json:"title"`
		Path     string `json:"path"`
	} `json:"subtitles"`
	Title    string  `json:"title"`
	Subtitle string  `json:"subtitle"`
	Duration float64 `json:"duration"`
}

// CastLink pede o link de stream do item pro Chromecast.
// compatible pede o modo HLS (a TV recusou o arquivo direto).
func (c *Client) CastLink(ctx context.Context, id string, compatible bool) (CastLink, error) {
	var l CastLink
	p := "/items/" + esc(id) + "/cast"
	if compatible {
		p += "?mode=hls"
	}
	err := c.call(ctx, http.MethodPost, p, nil, &l)
	return l, err
}
