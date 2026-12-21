package admin

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

const playsMax = 1000

var playLibraries = map[string]bool{"movies": true, "shows": true, "music": true, "games": true}

// GET /plays: o log de uso (quem tocou o quê, quando, por qual app), do mais
// novo pro mais antigo. Cada um vê o seu; o admin vê todos ou um (?user=).
func (a *api) plays(w http.ResponseWriter, r *http.Request, u *auth.User) {
	q := r.URL.Query()
	f := store.PlayFilter{UserID: u.ID}
	if name := strings.TrimSpace(q.Get("user")); name != "" && !strings.EqualFold(name, u.Name) {
		if !u.Admin {
			fail(w, http.StatusForbidden, "só o admin vê o log de outro usuário")
			return
		}
		other, err := a.d.Auth.UserByName(r.Context(), name)
		if err != nil || other == nil {
			fail(w, http.StatusNotFound, "usuário não encontrado")
			return
		}
		f.UserID = other.ID
	} else if u.Admin && name == "" {
		f.UserID = ""
	}
	if lib := q.Get("library"); lib != "" {
		if !playLibraries[lib] {
			fail(w, http.StatusBadRequest, "library inválida: "+lib)
			return
		}
		f.Library = lib
	}
	if s := q.Get("days"); s != "" {
		days, err := strconv.Atoi(s)
		if err != nil || days < 1 {
			fail(w, http.StatusBadRequest, "days é um número de dias, a partir de 1")
			return
		}
		f.Since = time.Now().AddDate(0, 0, -days)
	}
	if s := q.Get("limit"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 {
			fail(w, http.StatusBadRequest, "limit é um número, a partir de 1")
			return
		}
		f.Limit = min(n, playsMax)
	}
	items, err := a.d.Store.Plays(r.Context(), f)
	if err != nil {
		internal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
