package subsonic

import (
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/deps"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Native é a API nativa do Navidrome (o que a interface web e os painéis de
// admin dele usam): /auth/login e /api/{user,player,library,transcoding}.
// Escrita do zero, só o contrato que os clientes precisam; a sessão é um
// token comum do servidor, mandado em X-ND-Authorization: Bearer <token>.
type Native struct{ d *deps.Deps }

// NewNative monta o handler (caminhos sem o prefixo /music).
func NewNative(d *deps.Deps) http.Handler { return &Native{d: d} }

func jsonOut(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func jsonErr(w http.ResponseWriter, status int, msg string) {
	jsonOut(w, status, map[string]string{"error": msg})
}

type ndUser struct {
	ID          string `json:"id"`
	UserName    string `json:"userName"`
	Name        string `json:"name"`
	Email       string `json:"email"`
	IsAdmin     bool   `json:"isAdmin"`
	LastLoginAt string `json:"lastLoginAt,omitempty"`
	CreatedAt   string `json:"createdAt,omitempty"`
}

func toND(u *auth.User) ndUser {
	out := ndUser{ID: u.ID, UserName: u.Name, Name: u.Name, IsAdmin: u.Admin}
	if !u.LastLogin.IsZero() {
		out.LastLoginAt = u.LastLogin.UTC().Format(time.RFC3339)
	}
	if !u.CreatedAt.IsZero() {
		out.CreatedAt = u.CreatedAt.UTC().Format(time.RFC3339)
	}
	return out
}

func (n *Native) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := strings.Trim(r.URL.Path, "/")
	if p == "auth/login" && r.Method == http.MethodPost {
		n.login(w, r)
		return
	}
	u := n.authenticate(r)
	if u == nil {
		jsonErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	parts := strings.Split(p, "/")
	if len(parts) < 2 || parts[0] != "api" {
		http.NotFound(w, r)
		return
	}
	switch parts[1] {
	case "user":
		n.users(w, r, u, parts[2:])
	case "library":
		lib := map[string]any{"id": 1, "name": "Música"}
		if u.Admin { // caminho do disco só pro admin
			lib["path"] = n.d.Config.Music
		}
		jsonOut(w, http.StatusOK, []map[string]any{lib})
	case "player", "transcoding", "playlist", "radio":
		w.Header().Set("X-Total-Count", "0")
		jsonOut(w, http.StatusOK, []any{})
	default:
		http.NotFound(w, r)
	}
}

func (n *Native) authenticate(r *http.Request) *auth.User {
	tok := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("X-ND-Authorization"), "Bearer "))
	if tok == "" {
		tok = strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	}
	if tok == "" {
		return nil
	}
	u, _, err := n.d.Auth.CheckToken(r.Context(), tok, auth.KindSubsonic)
	if err != nil {
		return nil
	}
	return u
}

// POST /auth/login {username, password}
func (n *Native) login(w http.ResponseWriter, r *http.Request) {
	var body struct{ Username, Password string }
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
		jsonErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	u, err := n.d.Auth.Login(r.Context(), body.Username, body.Password)
	if err != nil {
		jsonErr(w, http.StatusUnauthorized, "Invalid username or password")
		return
	}
	tk, err := n.d.Auth.NewToken(r.Context(), auth.Token{UserID: u.ID, Kind: auth.KindSubsonic, Client: "navidrome-native",
		Device: r.UserAgent(), DeviceID: "nd-" + auth.RandomHex(4), Name: "nativo"}, "", 24*time.Hour)
	if err != nil {
		jsonErr(w, http.StatusInternalServerError, "erro interno")
		return
	}
	salt := auth.RandomHex(8)
	sum := md5.Sum([]byte(body.Password + salt))
	w.Header().Set("X-ND-Authorization", "Bearer "+tk.Token)
	jsonOut(w, http.StatusOK, map[string]any{
		"id": u.ID, "name": u.Name, "username": u.Name, "isAdmin": u.Admin, "token": tk.Token,
		"subsonicSalt": salt, "subsonicToken": hex.EncodeToString(sum[:]),
	})
}

// /api/user[/id]: só admin, até pra ver a si mesmo. O web só chama na tela
// de admin, e abrir o PUT pro próprio usuário deixaria ele virar admin.
func (n *Native) users(w http.ResponseWriter, r *http.Request, me *auth.User, rest []string) {
	ctx := r.Context()
	if !me.Admin {
		jsonErr(w, http.StatusForbidden, "Forbidden")
		return
	}
	if len(rest) == 0 {
		switch r.Method {
		case http.MethodGet:
			all, err := n.d.Auth.Users(ctx)
			if err != nil {
				jsonErr(w, http.StatusInternalServerError, "erro interno")
				return
			}
			out := make([]ndUser, 0, len(all))
			for _, u := range all {
				out = append(out, toND(u))
			}
			w.Header().Set("X-Total-Count", strconv.Itoa(len(out)))
			jsonOut(w, http.StatusOK, out)
		case http.MethodPost:
			var b struct {
				UserName string `json:"userName"`
				Password string `json:"password"`
				IsAdmin  bool   `json:"isAdmin"`
			}
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&b); err != nil {
				jsonErr(w, http.StatusBadRequest, "JSON inválido")
				return
			}
			u, err := n.d.Auth.CreateUser(ctx, b.UserName, b.Password, b.IsAdmin)
			if err != nil {
				jsonErr(w, http.StatusBadRequest, err.Error())
				return
			}
			jsonOut(w, http.StatusOK, map[string]string{"id": u.ID})
		default:
			http.NotFound(w, r)
		}
		return
	}
	target, err := n.d.Auth.User(ctx, rest[0])
	if err != nil {
		jsonErr(w, http.StatusNotFound, "not found")
		return
	}
	switch r.Method {
	case http.MethodGet:
		jsonOut(w, http.StatusOK, toND(target))
	case http.MethodPut:
		var b struct {
			IsAdmin  *bool  `json:"isAdmin"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&b); err != nil {
			jsonErr(w, http.StatusBadRequest, "JSON inválido")
			return
		}
		if b.Password != "" {
			if err := n.d.Auth.SetPassword(ctx, target.ID, b.Password); err != nil {
				jsonErr(w, http.StatusBadRequest, err.Error())
				return
			}
		}
		if b.IsAdmin != nil && *b.IsAdmin != target.Admin {
			if !*b.IsAdmin && target.ID == me.ID {
				jsonErr(w, http.StatusConflict, "não dá pra tirar o próprio admin")
				return
			}
			if _, err := n.d.Store.DB.ExecContext(ctx, `UPDATE users SET admin = ? WHERE id = ?`, *b.IsAdmin, target.ID); err != nil {
				jsonErr(w, http.StatusInternalServerError, "erro interno")
				return
			}
		}
		if target, err = n.d.Auth.User(ctx, target.ID); err != nil && !errors.Is(err, store.ErrNotFound) {
			jsonErr(w, http.StatusInternalServerError, "erro interno")
			return
		}
		jsonOut(w, http.StatusOK, toND(target))
	case http.MethodDelete:
		if target.ID == me.ID {
			jsonErr(w, http.StatusConflict, "não dá pra apagar a si mesmo")
			return
		}
		if err := n.d.Auth.DeleteUser(ctx, target.ID); err != nil {
			jsonErr(w, http.StatusInternalServerError, "erro interno")
			return
		}
		jsonOut(w, http.StatusOK, map[string]string{"id": target.ID})
	default:
		http.NotFound(w, r)
	}
}
