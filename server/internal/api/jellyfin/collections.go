package jellyfin

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/stanleygomes/arkflix/server/internal/collections"
	"github.com/stanleygomes/arkflix/server/internal/store"
)

// Coleções (BoxSet): filmes e séries agrupados por conta. Apagar a
// coleção nunca apaga o item do acervo.

var boxKinds = []string{store.KindMovie, store.KindSeries}

type box struct {
	c   *collections.Collection
	ids []string
}

func (c *rc) boxes() *collections.Collections { return collections.New(c.s.d.Store) }

// ownBox carrega uma coleção da conta (ok=false: não é coleção dela).
func (c *rc) ownBox(id string) (box, bool) {
	if c.user == nil {
		return box{}, false
	}
	return c.loadBox(id, c.uid())
}

// imageBox: a imagem é pública (como a dos itens); o id não se adivinha.
func (c *rc) imageBox(id string) (box, bool) { return c.loadBox(id, "") }

func (c *rc) loadBox(id, owner string) (box, bool) {
	if id == "" {
		return box{}, false
	}
	col, err := c.boxes().Get(c.ctx(), id)
	if err != nil || (owner != "" && col.UserID != owner) {
		return box{}, false
	}
	ids, err := c.boxes().Items(c.ctx(), col.ID)
	if err != nil {
		return box{}, false
	}
	return box{col, ids}, true
}

// liveIDs: só os itens que ainda existem no acervo, na ordem.
func (c *rc) liveIDs(b box) []string {
	var out []string
	for _, id := range b.ids {
		if it := c.lookup(id); it != nil {
			out = append(out, id)
		}
	}
	return out
}

func (c *rc) allBoxes() ([]box, error) {
	if c.user == nil {
		return nil, nil
	}
	cs, err := c.boxes().Own(c.ctx(), c.uid())
	if err != nil {
		return nil, err
	}
	var out []box
	for _, col := range cs {
		ids, err := c.boxes().Items(c.ctx(), col.ID)
		if err != nil {
			return nil, err
		}
		out = append(out, box{col, ids})
	}
	return out, nil
}

// boxImage: a capa é o pôster do primeiro item que tiver.
func (c *rc) boxImage(b box) string {
	for _, id := range c.liveIDs(b) {
		if src := c.imageSrc(c.lookup(id), "Primary"); src != "" {
			return src
		}
	}
	return ""
}

func (c *rc) boxDto(b box) itemDto {
	d := newItemDto(c.s.serverID)
	d.Name, d.Id, d.Type, d.IsFolder = b.c.Name, b.c.ID, "BoxSet", true
	d.SortName, d.ParentId, d.LocationType = strings.ToLower(b.c.Name), rootID, "FileSystem"
	d.DateCreated, d.DisplayPreferencesId = jfTime(b.c.Created), b.c.ID
	d.Etag = hash(b.c.ID, b.c.Updated.String())[:16]
	d.CanDelete = true
	n := len(c.liveIDs(b))
	d.ChildCount, d.RecursiveItemCount = intp(n), intp(n)
	if t := c.tag(c.boxImage(b)); t != "" {
		d.ImageTags["Primary"] = t
		d.PrimaryImageAspectRatio = 2.0 / 3.0
	}
	d.UserData = &userDataDto{Key: b.c.ID, ItemId: b.c.ID}
	return d
}

// onlyBoxes: IncludeItemTypes pede só BoxSet.
func (c *rc) onlyBoxes() bool {
	types := c.ql("IncludeItemTypes", ",|")
	return len(types) > 0 && !slices.ContainsFunc(types, func(t string) bool { return !strings.EqualFold(t, "boxset") })
}

// boxQuery trata o /Items que é de coleção; false = não era.
func (s *Server) boxQuery(c *rc) bool {
	parent := store.NormalizeID(c.qs("ParentId"))
	if c.onlyBoxes() && (parent == "" || parent == rootID) {
		bs, err := c.allBoxes()
		if err != nil {
			c.err(err)
			return true
		}
		if t := strings.TrimSpace(c.qs("SearchTerm")); t != "" {
			bs = filter(bs, func(b box) bool { return strings.Contains(store.Fold(b.c.Name), store.Fold(t)) })
		}
		out := []itemDto{}
		for _, b := range bs {
			out = append(out, c.boxDto(b))
		}
		c.json(page(out, c))
		return true
	}
	if parent == "" || parent == rootID {
		return false
	}
	if _, ok := s.viewByID(parent); ok {
		return false
	}
	if b, ok := c.ownBox(parent); ok {
		s.boxItems(c, b)
		return true
	}
	return false
}

// boxItems responde os itens da coleção, na ordem.
func (s *Server) boxItems(c *rc, b box) {
	q := query{}
	q.in("i.id", b.ids)
	kinds, ok := c.kinds()
	if !ok {
		c.json(result(nil, 0, 0))
		return
	}
	if kinds != nil {
		q.in("i.kind", kinds)
	}
	c.filters(&q)
	// com SortBy, na ordem pedida; sem, na ordem da coleção
	q.order = c.sortOrder()
	rows, _, err := c.run(q)
	if err != nil {
		c.err(err)
		return
	}
	out := []itemDto{}
	if q.order != nil {
		for _, r := range rows {
			out = append(out, c.dto(r.it, r.ud))
		}
		c.json(page(out, c))
		return
	}
	byID := map[string]row{}
	for _, r := range rows {
		byID[r.it.ID] = r
	}
	for _, id := range b.ids {
		if r, ok := byID[id]; ok {
			out = append(out, c.dto(r.it, r.ud))
		}
	}
	c.json(page(out, c))
}

// boxItemIDs fica só com ids de filmes e séries que existem.
func (c *rc) boxItemIDs(ids []string) []string {
	var out []string
	for _, id := range normIDs(ids) {
		if it := c.lookup(id); it != nil && slices.Contains(boxKinds, it.Kind) {
			out = append(out, it.ID)
		}
	}
	return out
}

// POST /Collections?name=&ids=
func (s *Server) createCollection(c *rc) {
	col, err := c.boxes().Create(c.ctx(), c.user.ID, c.qs("Name"), c.boxItemIDs(c.ql("Ids", ",")))
	if errors.Is(err, collections.ErrName) {
		c.fail(http.StatusBadRequest, "Name is required")
		return
	}
	if err != nil {
		c.err(err)
		return
	}
	c.json(map[string]string{"Id": col.ID})
}

func (c *rc) ownBoxOr404() (box, bool) {
	b, ok := c.ownBox(c.pid("id"))
	if !ok {
		c.fail(http.StatusNotFound, "Collection not found")
	}
	return b, ok
}

// POST /Collections/{id}/Items?ids=
func (s *Server) addToCollection(c *rc) {
	b, ok := c.ownBoxOr404()
	if !ok {
		return
	}
	if err := c.boxes().Add(c.ctx(), b.c.ID, c.boxItemIDs(c.ql("Ids", ","))); err != nil {
		c.err(err)
		return
	}
	c.noContent()
}

// DELETE /Collections/{id}/Items?ids=
func (s *Server) removeFromCollection(c *rc) {
	b, ok := c.ownBoxOr404()
	if !ok {
		return
	}
	if err := c.boxes().Remove(c.ctx(), b.c.ID, c.ql("Ids", ",")); err != nil {
		c.err(err)
		return
	}
	c.noContent()
}

// boxCount: quantas coleções a conta tem.
func (c *rc) boxCount() int {
	bs, _ := c.allBoxes()
	return len(bs)
}
