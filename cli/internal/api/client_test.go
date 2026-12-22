package api

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestErrorsAndUpload(t *testing.T) {
	var got map[string]string
	var body string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer ark_x" {
			w.WriteHeader(401)
			w.Write([]byte(`{"error":"login necessário"}`))
			return
		}
		switch r.URL.Path {
		case "/api/v1/upload":
			got = map[string]string{}
			mr, err := r.MultipartReader()
			if err != nil {
				t.Error(err)
				return
			}
			for {
				p, err := mr.NextPart()
				if err != nil {
					break
				}
				b, _ := io.ReadAll(p)
				if p.FileName() != "" {
					body = p.FileName() + "=" + string(b)
				} else {
					got[p.FormName()] = string(b)
				}
			}
			w.WriteHeader(201)
			w.Write([]byte(`{"saved":["x"]}`))
		default:
			w.WriteHeader(404)
			w.Write([]byte("sem json"))
		}
	}))
	defer srv.Close()
	ctx := context.Background()

	if err := New(srv.URL, "ruim", "t").Do(ctx, "GET", "/me", nil, nil, nil); !IsStatus(err, 401) {
		t.Fatal("queria 401:", err)
	}
	c := New(srv.URL+"/", "ark_x", "t")
	if err := c.Do(ctx, "GET", "/nada", nil, nil, nil); !IsStatus(err, 404) || err.Error() != "servidor respondeu 404: sem json" {
		t.Fatal(err)
	}
	f := filepath.Join(t.TempDir(), "jogo.sfc")
	os.WriteFile(f, []byte("rom"), 0o644)
	if _, err := c.Upload(ctx, map[string]string{"kind": "rom", "platform": "snes", "title": ""}, []string{f}); err != nil {
		t.Fatal(err)
	}
	if got["kind"] != "rom" || got["platform"] != "snes" || body != "jogo.sfc=rom" {
		t.Errorf("campos %v, arquivo %q", got, body)
	}
	if _, ok := got["title"]; ok {
		t.Error("campo vazio não devia ir")
	}
}

func TestIsUsage(t *testing.T) {
	if !IsUsage(&Error{Status: 400, Msg: "x"}) || IsUsage(&Error{Status: 404}) || IsUsage(&Error{Status: 500}) || IsUsage(io.EOF) {
		t.Error("só o 400 é erro de uso")
	}
}
