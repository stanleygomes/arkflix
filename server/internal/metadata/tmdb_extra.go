package metadata

import (
	"strings"
)

// O que o detalhe mostra além da sinopse: trailer, classificação, estúdio
// e elenco/equipe. Tudo vem do mesmo pedido de detalhes (append_to_response)
// e fica em Extra: trailer, certification, cert_descriptors, studios, people.

type tmdbVideo struct {
	Key      string  `json:"key"`
	Site     string  `json:"site"`
	Type     string  `json:"type"`
	Official bool    `json:"official"`
	Lang     *string `json:"iso_639_1"`
}

type tmdbExtras struct {
	Videos struct {
		Results []tmdbVideo `json:"results"`
	} `json:"videos"`
	Credits struct {
		Cast []struct {
			ID        int    `json:"id"`
			Name      string `json:"name"`
			Character string `json:"character"`
		} `json:"cast"`
		Crew []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
			Job  string `json:"job"`
		} `json:"crew"`
	} `json:"credits"`
	ReleaseDates struct {
		Results []struct {
			Country string `json:"iso_3166_1"`
			Dates   []struct {
				Certification string   `json:"certification"`
				Descriptors   []string `json:"descriptors"`
				Type          int      `json:"type"`
			} `json:"release_dates"`
		} `json:"results"`
	} `json:"release_dates"`
	ContentRatings struct {
		Results []struct {
			Country     string   `json:"iso_3166_1"`
			Rating      string   `json:"rating"`
			Descriptors []string `json:"descriptors"`
		} `json:"results"`
	} `json:"content_ratings"`
	Companies []struct {
		Name string `json:"name"`
	} `json:"production_companies"`
	CreatedBy []struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	} `json:"created_by"`
}

const maxCast = 20

// pickTrailer: trailer do YouTube, no idioma antes do inglês, oficial
// antes do resto. Vazio = não tem.
func pickTrailer(vs []tmdbVideo, lang string) string {
	want := strings.ToLower(strings.SplitN(lang, "-", 2)[0])
	for _, l := range []string{want, "en"} {
		for _, official := range []bool{true, false} {
			for _, v := range vs {
				vl := ""
				if v.Lang != nil {
					vl = strings.ToLower(*v.Lang)
				}
				if v.Site == "YouTube" && v.Type == "Trailer" && v.Key != "" && vl == l && v.Official == official {
					return v.Key
				}
			}
		}
	}
	return ""
}

// certification: a classificação indicativa do Brasil ("L", "10", "14"...).
func (e *tmdbExtras) certification() (string, []string) {
	for _, r := range e.ReleaseDates.Results {
		if r.Country != "BR" {
			continue
		}
		cert, desc := "", []string(nil)
		for _, d := range r.Dates {
			if d.Certification != "" && (cert == "" || d.Type == 3) {
				cert, desc = d.Certification, d.Descriptors
			}
		}
		if cert != "" {
			return cert, desc
		}
	}
	for _, r := range e.ContentRatings.Results {
		if r.Country == "BR" && r.Rating != "" {
			return r.Rating, r.Descriptors
		}
	}
	return "", nil
}

// people: diretores, roteiristas, produtores e o elenco (os primeiros).
// Série: quem criou entra como "Creator".
func (e *tmdbExtras) people() []any {
	out := []any{}
	seen := map[string]bool{}
	add := func(id int, name, role, typ string) {
		key := typ + "/" + name
		if name == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, map[string]any{"id": id, "name": name, "role": role, "type": typ})
	}
	for _, c := range e.CreatedBy {
		add(c.ID, c.Name, "", "Creator")
	}
	jobs := map[string]string{"Director": "Director", "Producer": "Producer", "Executive Producer": "Producer",
		"Writer": "Writer", "Screenplay": "Writer", "Story": "Writer", "Novel": "Writer"}
	for _, typ := range []string{"Director", "Writer", "Producer"} {
		for _, c := range e.Credits.Crew {
			if jobs[c.Job] == typ {
				add(c.ID, c.Name, c.Job, typ)
			}
		}
	}
	for i, c := range e.Credits.Cast {
		if i >= maxCast {
			break
		}
		add(c.ID, c.Name, c.Character, "Actor")
	}
	return out
}

// extras monta as chaves de Extra a partir dos detalhes.
func (f *Fetcher) tmdbExtras(e *tmdbExtras) map[string]any {
	out := map[string]any{"people": e.people()}
	if k := pickTrailer(e.Videos.Results, f.lang()); k != "" {
		out["trailer"] = k
	}
	if cert, desc := e.certification(); cert != "" {
		out["certification"] = cert
		if len(desc) > 0 {
			out["cert_descriptors"] = desc
		}
	}
	var studios []string
	for _, c := range e.Companies {
		if c.Name != "" {
			studios = append(studios, c.Name)
		}
	}
	out["studios"] = studios
	return out
}
