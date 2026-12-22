package jellyfin

import (
	"context"
	"testing"
)

func TestCollections(t *testing.T) {
	e := setup(t)
	var none plListT
	e.get("/Items?IncludeItemTypes=BoxSet&Recursive=true", &none)
	eq(t, "sem coleções", none.TotalRecordCount, 0)

	var created struct{ Id string }
	if code := e.call("POST", "/Collections?name=Carros&ids="+e.ids.MovieBig, nil, &created); code != 200 || len(created.Id) != 32 {
		t.Fatalf("criar: %d %+v", code, created)
	}
	id := created.Id
	if code := e.call("POST", "/Collections?name=%20", nil, nil); code != 400 {
		t.Fatalf("sem nome: %d", code)
	}
	// mídia que não é filme/série é ignorada
	if code := e.call("POST", "/Collections/"+id+"/Items?ids="+e.ids.MoviePixel+","+e.ids.TrackBop, nil, nil); code != 204 {
		t.Fatalf("pôr: %d", code)
	}
	e.call("POST", "/Collections/"+id+"/Items?ids="+e.ids.MoviePixel, nil, nil) // repetido

	var boxes plListT
	e.get("/Items?IncludeItemTypes=BoxSet&Recursive=true", &boxes)
	eq(t, "lista", boxes.TotalRecordCount, 1)
	b := boxes.Items[0]
	eq(t, "tipo", b.Type, "BoxSet")
	eq(t, "nome", b.Name, "Carros")
	eq(t, "ChildCount", *b.ChildCount, 2)
	if b.ImageTags["Primary"] == "" {
		t.Fatal("capa = pôster do 1º item")
	}
	if resp, _ := e.req("GET", "/Items/"+id+"/Images/Primary", nil, "Authorization", ""); resp.StatusCode != 200 {
		t.Fatalf("capa sem login: %d", resp.StatusCode)
	}
	var one plItemT
	e.get("/Items/"+id, &one)
	eq(t, "detalhe", one.Type, "BoxSet")

	var kids plListT
	e.get("/Items?ParentId="+id, &kids)
	eq(t, "filhos", kids.TotalRecordCount, 2)
	eq(t, "ordem", kids.Items[0].Id, e.ids.MovieBig)

	var counts struct{ BoxSetCount int }
	e.get("/Items/Counts", &counts)
	eq(t, "contagem", counts.BoxSetCount, 1)

	if code := e.call("DELETE", "/Collections/"+id+"/Items?ids="+e.ids.MovieBig, nil, nil); code != 204 {
		t.Fatalf("tirar: %d", code)
	}
	e.get("/Items?ParentId="+id, &kids)
	eq(t, "depois de tirar", kids.TotalRecordCount, 1)
	var mv plItemT
	e.get("/Items/"+e.ids.MovieBig, &mv) // o filme continua
	eq(t, "filme intacto", mv.Id, e.ids.MovieBig)

	if code := e.call("DELETE", "/Items/"+id, nil, nil); code != 204 {
		t.Fatalf("apagar: %d", code)
	}
	e.get("/Items?IncludeItemTypes=BoxSet&Recursive=true", &boxes)
	eq(t, "apagada", boxes.TotalRecordCount, 0)
	e.get("/Items/"+e.ids.MovieBig, &mv)
	e.get("/Items/"+e.ids.MoviePixel, &mv)
	if _, err := e.k.Deps.Store.Item(context.Background(), e.ids.MoviePixel); err != nil {
		t.Fatalf("filme sumiu: %v", err)
	}
	if code := e.call("POST", "/Collections/"+id+"/Items?ids="+e.ids.MovieBig, nil, nil); code != 404 {
		t.Fatalf("pôr em apagada: %d", code)
	}
}

// Itens da coleção na ordem pedida (o web pede SortBy=PremiereDate); sem
// SortBy, na ordem da coleção.
func TestCollectionItemsSort(t *testing.T) {
	e := setup(t)
	var created struct{ Id string }
	if code := e.call("POST", "/Collections?name=Saga&ids="+e.ids.MovieBig+","+e.ids.MoviePixel, nil, &created); code != 200 {
		t.Fatalf("criar: %d", code)
	}
	base := "/Items?Recursive=true&IncludeItemTypes=Movie,Series&ParentId=" + created.Id
	eq(t, "ordem da coleção", joined(names(e.list(base).Items)), "O Grande Teste|Curta Pixel")
	eq(t, "lançamento", joined(names(e.list(base+"&SortBy=PremiereDate&SortOrder=Ascending").Items)), "Curta Pixel|O Grande Teste")
	eq(t, "nome desc", joined(names(e.list(base+"&SortBy=SortName&SortOrder=Descending").Items)), "O Grande Teste|Curta Pixel")
}
