package metadata

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"io"
	"net/url"
	"os"

	"github.com/stanleygomes/arkflix/server/internal/store"
)

// maxHash é o maior arquivo que vale a pena ler inteiro pra calcular o MD5.
const maxHash = 512 << 20

// hasheousResp é o pedaço da resposta de /Lookup/ByHash que interessa: o
// nome oficial (No-Intro, Redump...) que o libretro usa nas capas.
type hasheousResp struct {
	Name      string `json:"name"`
	Signature struct {
		Game struct {
			Name string `json:"name"`
		} `json:"game"`
	} `json:"signature"`
	Signatures map[string][]struct {
		Game struct {
			Name string `json:"name"`
		} `json:"game"`
	} `json:"signatures"`
}

// hasheousNames acha, pelo MD5 da ROM no Hasheous (sem chave), o nome
// oficial do jogo. O nome do arquivo nem sempre bate com o do libretro; o
// do hash sim. Falha ou ROM sem hash: nenhum nome extra.
func (f *Fetcher) hasheousNames(ctx context.Context, it *store.Item) []string {
	if f.urls.hasheous == "" {
		return nil
	}
	sum := romMD5(it)
	if sum == "" {
		return nil
	}
	var r hasheousResp
	if err := f.http.getJSON(ctx, f.lim.hasheous, f.urls.hasheous+"/api/v1/Lookup/ByHash/md5/"+url.PathEscape(sum), nil, &r); err != nil {
		return nil
	}
	var out []string
	add := func(s string) {
		if s == "" {
			return
		}
		for _, o := range out {
			if o == s {
				return
			}
		}
		out = append(out, s)
	}
	add(r.Signature.Game.Name)
	for _, k := range []string{"NoIntros", "Redump", "TOSEC", "None"} {
		for _, s := range r.Signatures[k] {
			add(s.Game.Name)
		}
	}
	add(r.Name)
	return out
}

// romMD5 é o MD5 guardado da ROM, ou o do arquivo (ROM de arquivo único).
func romMD5(it *store.Item) string {
	for _, fl := range it.Files() {
		if fl.MD5 != "" && len(it.Files()) == 1 {
			return fl.MD5
		}
	}
	st, err := os.Stat(it.Path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > maxHash {
		return ""
	}
	fh, err := os.Open(it.Path)
	if err != nil {
		return ""
	}
	defer fh.Close()
	h := md5.New()
	if _, err := io.Copy(h, fh); err != nil {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
}
