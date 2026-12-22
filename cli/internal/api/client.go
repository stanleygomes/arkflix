// Package api fala com a API própria do arkflix-server (/api/v1) com um
// token de API (ark_...). Não sabe de SSH nem de config: recebe o endereço.
package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Prefix: onde a API mora no servidor.
const Prefix = "/api/v1"

// Client: um servidor e um token.
type Client struct {
	Base  string // http(s)://host[:porta], sem barra no fim
	Token string
	HTTP  *http.Client
	Agent string // User-Agent
}

// New: cliente com timeout de 30 s (upload usa outro, sem limite).
func New(base, token, agent string) *Client {
	return &Client{Base: strings.TrimRight(base, "/"), Token: token, Agent: agent,
		HTTP: &http.Client{Timeout: 30 * time.Second}}
}

// Error: resposta de erro do servidor ({"error": "..."}).
type Error struct {
	Status int
	Msg    string
}

func (e *Error) Error() string {
	switch e.Status {
	case http.StatusUnauthorized:
		return "token inválido ou revogado: rode `arkflix login` (" + e.Msg + ")"
	case http.StatusForbidden:
		return "sem permissão: " + e.Msg
	}
	return fmt.Sprintf("servidor respondeu %d: %s", e.Status, e.Msg)
}

// IsStatus: o erro é uma resposta com esse status.
func IsStatus(err error, status int) bool {
	var e *Error
	return errors.As(err, &e) && e.Status == status
}

// IsUsage: o servidor recusou o pedido (400), quase sempre um filtro ou
// valor errado de quem chamou: a CLI sai com 2 (uso), não 1.
func IsUsage(err error) bool { return IsStatus(err, http.StatusBadRequest) }

// Raw faz a chamada e devolve o corpo cru (JSON). body vira JSON.
func (c *Client) Raw(ctx context.Context, method, path string, query url.Values, body any) ([]byte, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
	}
	u := c.Base + Prefix + path
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, u, rd)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return c.do(c.HTTP, req)
}

func (c *Client) do(hc *http.Client, req *http.Request) ([]byte, error) {
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	req.Header.Set("Accept", "application/json")
	if c.Agent != "" {
		req.Header.Set("User-Agent", c.Agent)
	}
	res, err := hc.Do(req)
	if err != nil {
		return nil, fmt.Errorf("não falei com %s: %w", c.Base, err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 64<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		var e struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &e)
		if e.Error == "" {
			e.Error = strings.TrimSpace(string(raw))
		}
		if e.Error == "" {
			e.Error = http.StatusText(res.StatusCode)
		}
		return nil, &Error{Status: res.StatusCode, Msg: e.Error}
	}
	return raw, nil
}

// Do faz a chamada e decodifica a resposta em out (nil = ignora).
func (c *Client) Do(ctx context.Context, method, path string, query url.Values, body, out any) error {
	raw, err := c.Raw(ctx, method, path, query, body)
	if err != nil || out == nil || len(raw) == 0 {
		return err
	}
	return json.Unmarshal(raw, out)
}

// Upload manda arquivos pro POST /upload com os campos de destino
// (kind, title, year...). Os campos vão antes dos arquivos: o servidor
// grava direto no destino, sem área de espera.
func (c *Client) Upload(ctx context.Context, fields map[string]string, files []string) ([]byte, error) {
	pr, pw := io.Pipe()
	mw := multipart.NewWriter(pw)
	go func() {
		err := func() error {
			for k, v := range fields {
				if v == "" {
					continue
				}
				if err := mw.WriteField(k, v); err != nil {
					return err
				}
			}
			for _, f := range files {
				fh, err := os.Open(f)
				if err != nil {
					return err
				}
				part, err := mw.CreateFormFile("file", filepath.Base(f))
				if err == nil {
					_, err = io.Copy(part, fh)
				}
				fh.Close()
				if err != nil {
					return err
				}
			}
			return mw.Close()
		}()
		pw.CloseWithError(err)
	}()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Base+Prefix+"/upload", pr)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return c.do(&http.Client{}, req) // sem timeout: arquivo grande demora
}
