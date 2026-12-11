package jellyfin

import "testing"

func TestDetails(t *testing.T) {
	e := setup(t)
	extra := `{"rating":7.3,"tagline":"Tag","certification":"14","cert_descriptors":["Violência"],"trailer":"abc123",
"studios":["Estúdio Um"],"tmdb_id":11,"imdb_id":"tt11",
"people":[{"id":3,"name":"Carla","role":"Director","type":"Director"},{"id":1,"name":"Ana","role":"Mara","type":"Actor"}]}`
	if _, err := e.k.Deps.Store.DB.Exec(`UPDATE items SET extra = ? WHERE id = ?`, extra, e.ids.MovieBig); err != nil {
		t.Fatal(err)
	}
	var d struct {
		OfficialRating    string
		CommunityRating   float64
		RatingDescriptors []string
		Taglines          []string
		RemoteTrailers    []struct{ Url, Name string }
		Studios           []struct{ Name, Id string }
		People            []struct{ Id, Name, Role, Type string }
		ProviderIds       map[string]string
	}
	e.get("/Items/"+e.ids.MovieBig, &d)
	eq(t, "classificação", d.OfficialRating, "14")
	eq(t, "nota", d.CommunityRating, 7.3)
	eq(t, "descritor", d.RatingDescriptors[0], "Violência")
	eq(t, "tagline", d.Taglines[0], "Tag")
	eq(t, "trailer", d.RemoteTrailers[0].Url, "https://www.youtube.com/watch?v=abc123")
	eq(t, "estúdio", d.Studios[0].Name, "Estúdio Um")
	eq(t, "pessoas", len(d.People), 2)
	eq(t, "diretor", d.People[0].Type+":"+d.People[0].Name, "Director:Carla")
	if len(d.People[1].Id) != 32 {
		t.Fatalf("id da pessoa: %q", d.People[1].Id)
	}
	eq(t, "tmdb", d.ProviderIds["Tmdb"], "11")

	// sem metadados: nada de trailer nem campos vazios
	var bare struct {
		OfficialRating string
		RemoteTrailers []any
	}
	e.get("/Items/"+e.ids.MoviePixel, &bare)
	eq(t, "sem classificação", bare.OfficialRating, "")
	eq(t, "sem trailer", len(bare.RemoteTrailers), 0)
}

func TestCriticRatings(t *testing.T) {
	e := setup(t)
	extra := `{"rating":6.1,"imdb_rating":7.3,"rt_score":98,"metascore":83}`
	if _, err := e.k.Deps.Store.DB.Exec(`UPDATE items SET extra = ? WHERE id = ?`, extra, e.ids.MovieBig); err != nil {
		t.Fatal(err)
	}
	var d struct{ CommunityRating, ImdbRating, CriticRating, Metascore float64 }
	e.get("/Items/"+e.ids.MovieBig, &d)
	eq(t, "IMDb", d.CommunityRating, 7.3)
	eq(t, "IMDb explícito", d.ImdbRating, 7.3)
	eq(t, "Rotten Tomatoes", d.CriticRating, 98.0)
	eq(t, "Metacritic", d.Metascore, 83.0)
}
