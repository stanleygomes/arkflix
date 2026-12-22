package admin

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/stanleygomes/arkflix/server/internal/auth"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

var searchKinds = map[string]bool{store.KindMovie: true, store.KindSeries: true, store.KindSeason: true,
	store.KindEpisode: true, store.KindArtist: true, store.KindAlbum: true, store.KindTrack: true,
	store.KindPlatform: true, store.KindRom: true, store.KindFirmware: true}

// GET /items?q=&kind=&parent=&platform=&limit=&offset=: busca no acervo.
// Sem kind, procura nos itens "de topo" (filme, série, artista, álbum, ROM).
func (a *api) search(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	q := r.URL.Query()
	where := []string{"1=1"}
	var args []any
	if kinds := q.Get("kind"); kinds != "" {
		var marks []string
		for k := range strings.SplitSeq(kinds, ",") {
			k = strings.TrimSpace(k)
			if !searchKinds[k] {
				fail(w, http.StatusBadRequest, "kind inválido: "+k)
				return
			}
			marks = append(marks, "?")
			args = append(args, k)
		}
		where = append(where, "i.kind IN ("+strings.Join(marks, ",")+")")
	} else if q.Get("parent") == "" {
		where = append(where, "i.kind IN ('movie','series','artist','album','rom')")
	}
	if s := strings.TrimSpace(q.Get("q")); s != "" {
		// fold: sem acento e minúsculo também fora do ASCII (o LOWER do SQLite só
		// mexe em A-Z, então "serie" não achava "Série")
		like := "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(store.Fold(s)) + "%"
		where = append(where, `(fold(i.name) LIKE ? ESCAPE '\' OR fold(i.artist) LIKE ? ESCAPE '\' OR fold(i.album) LIKE ? ESCAPE '\')`)
		args = append(args, like, like, like)
	}
	if p := q.Get("parent"); p != "" {
		where = append(where, "i.parent_id = ?")
		args = append(args, store.NormalizeID(p))
	}
	if p := q.Get("platform"); p != "" {
		where = append(where, "i.platform = ?")
		args = append(args, p)
	}
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 500 {
		limit = 50
	}
	offset, _ := strconv.Atoi(q.Get("offset"))
	cond := strings.Join(where, " AND ")
	var total int
	if err := a.d.Store.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM items i WHERE `+cond, args...).Scan(&total); err != nil {
		internal(w, err)
		return
	}
	list, err := a.d.Store.Items(r.Context(), `SELECT `+store.ItemColumns+` FROM items i WHERE `+cond+
		` ORDER BY i.parent_idx, i.idx, i.sort_name LIMIT ? OFFSET ?`, append(args, limit, max(offset, 0))...)
	if err != nil {
		internal(w, err)
		return
	}
	out := []itemJSON{}
	for _, it := range list {
		out = append(out, a.itemJSON(r.Context(), it))
	}
	writeJSON(w, http.StatusOK, map[string]any{"total": total, "items": out})
}

// GET /items/{id}: o item com detalhes (caminho só pro admin).
func (a *api) itemDetail(w http.ResponseWriter, r *http.Request, u *auth.User) {
	ctx := r.Context()
	it, err := a.item(ctx, r.PathValue("id"))
	if err != nil {
		internal(w, err)
		return
	}
	var children int
	a.d.Store.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM items WHERE parent_id = ?`, it.ID).Scan(&children)
	out := map[string]any{
		"item": a.itemJSON(ctx, it), "library": it.Library, "parentId": it.ParentID, "overview": it.Overview,
		"genres": it.Genres, "premiere": it.Premiere, "index": it.Index, "parentIndex": it.ParentIndex,
		"artist": it.Artist, "album": it.Album, "duration": it.Duration, "size": it.Size,
		"container": it.Container, "width": it.Width, "height": it.Height, "children": children,
		"addedAt": date(it.AddedAt), "updatedAt": date(it.UpdatedAt),
	}
	if u.Admin {
		out["path"] = it.RelPath
	}
	writeJSON(w, http.StatusOK, out)
}
