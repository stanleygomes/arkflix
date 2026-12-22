package web

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// spa serve o build do web em prefix (ex.: "/app/"). Arquivo que existe sai
// como está; qualquer outro caminho sem extensão cai no index.html (as rotas
// do web são do navegador). Sem listagem de pasta.
func spa(dir, prefix string) http.Handler {
	index := filepath.Join(dir, "index.html")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "método não permitido", http.StatusMethodNotAllowed)
			return
		}
		// a rota casa o prefixo sem diferenciar maiúsculas ("/APP/..."): tira
		// do mesmo jeito, como strip faz pros serviços
		p := r.URL.Path
		if strings.EqualFold(p, strings.TrimSuffix(prefix, "/")) {
			http.Redirect(w, r, prefix, http.StatusMovedPermanently)
			return
		}
		if len(p) >= len(prefix) && strings.EqualFold(p[:len(prefix)], prefix) {
			p = p[len(prefix):]
		}
		rel := path.Clean("/" + p)
		file := filepath.Join(dir, filepath.FromSlash(rel))
		if st, err := os.Stat(file); err == nil && st.Mode().IsRegular() {
			if strings.HasPrefix(rel, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache")
			}
			http.ServeFile(w, r, file)
			return
		}
		if path.Ext(rel) != "" { // arquivo que não existe: 404 de verdade
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, index)
	})
}
