package admin

import (
	"embed"
	"github.com/stanleygomes/arkflix/server/internal/auth"
	"io/fs"
	"net/http"
	"strings"
)

// route é uma rota da API. A tabela é a única fonte: monta o mux e o OpenAPI.
type route struct {
	Method, Path string
	Level        level
	Tag, Summary string
	Fn           handlerFunc
	Body         string // nome do schema do corpo JSON ("" = sem corpo ou multipart)
	Multipart    bool
	Status       int // resposta de sucesso (padrão 200)
}

func (a *api) routes() []route {
	return []route{
		{Method: "GET", Path: "/info", Level: public, Tag: "servidor", Summary: "Produto, versão, nome e se escreve em disco", Fn: a.info},
		{Method: "GET", Path: "/me", Level: user, Tag: "servidor", Summary: "Usuário do token", Fn: a.me},
		{Method: "POST", Path: "/auth/login", Level: public, Tag: "auth", Summary: "Usuário e senha -> token de API (não expira; revogue com DELETE /tokens/{id})", Fn: a.login, Body: "Login", Status: 201},
		{Method: "GET", Path: "/tokens", Level: user, Tag: "auth", Summary: "Tokens de API do usuário (sem o valor)", Fn: a.listTokens},
		{Method: "POST", Path: "/tokens", Level: user, Tag: "auth", Summary: "Cria outro token de API pro mesmo usuário", Fn: a.createToken, Body: "NewToken", Status: 201},
		{Method: "DELETE", Path: "/tokens/{id}", Level: user, Tag: "auth", Summary: "Revoga um token de API (current = o desta chamada)", Fn: a.revokeToken, Status: 204},
		{Method: "GET", Path: "/openapi.json", Level: public, Tag: "servidor", Summary: "Este contrato (OpenAPI 3)", Fn: a.openapi},
		{Method: "GET", Path: "/docs", Level: public, Tag: "servidor", Summary: "Swagger UI", Fn: a.docs},
		{Method: "GET", Path: "/docs/{file}", Level: public, Tag: "servidor", Summary: "Arquivos do Swagger UI (embutidos)", Fn: a.docsFile},

		{Method: "GET", Path: "/status", Level: admin, Tag: "admin", Summary: "Bibliotecas, scan, metadados e quem está usando", Fn: a.status},
		{Method: "GET", Path: "/metrics", Level: admin, Tag: "admin", Summary: "Processo, banco, disco, acervo (bytes por tipo, maiores itens) e uso; ?disk=1 mede as pastas", Fn: a.metrics},
		{Method: "POST", Path: "/scan", Level: admin, Tag: "admin", Summary: "Dispara o scan", Fn: a.scan, Status: 202},
		{Method: "GET", Path: "/users", Level: admin, Tag: "admin", Summary: "Lista usuários", Fn: a.users},
		{Method: "POST", Path: "/users", Level: admin, Tag: "admin", Summary: "Cria usuário", Fn: a.createUser, Body: "NewUser", Status: 201},
		{Method: "PATCH", Path: "/users/{id}", Level: admin, Tag: "admin", Summary: "Troca senha ou papel", Fn: a.patchUser, Body: "UserPatch"},
		{Method: "DELETE", Path: "/users/{id}", Level: admin, Tag: "admin", Summary: "Apaga usuário", Fn: a.deleteUser, Status: 204},
		{Method: "GET", Path: "/plays", Level: user, Tag: "uso", Summary: "Log de plays, do mais novo pro mais antigo (user só pro admin; library, days, limit até 1000)", Fn: a.plays},
		{Method: "GET", Path: "/platforms", Level: admin, Tag: "admin", Summary: "Consoles do acervo", Fn: a.platforms},
		{Method: "POST", Path: "/upload", Level: admin, Tag: "arquivos", Summary: "Envia arquivo pra pasta certa (exige writable)", Fn: a.upload, Multipart: true, Status: 201},

		{Method: "GET", Path: "/items", Level: user, Tag: "acervo", Summary: "Busca no acervo (q, kind, parent, platform, limit, offset)", Fn: a.search},
		{Method: "GET", Path: "/items/{id}", Level: user, Tag: "acervo", Summary: "Item com detalhes (caminho só pro admin)", Fn: a.itemDetail},
		{Method: "POST", Path: "/items/{id}/hide", Level: admin, Tag: "arquivos", Summary: "Esconde o item (move pra pasta de escondidos; exige writable)", Fn: a.hide, Status: 204},
		{Method: "POST", Path: "/items/{id}/refresh", Level: admin, Tag: "arquivos", Summary: "Busca os metadados do item de novo", Fn: a.refresh, Status: 202},
		{Method: "POST", Path: "/items/{id}/cast", Level: user, Tag: "cinema", Summary: "Link de stream pro Chromecast: token curto, só leitura e só deste item", Fn: a.cast},
		{Method: "POST", Path: "/cast/log", Level: user, Tag: "cinema", Summary: "Registra no log do servidor um evento do Chromecast visto pelo app (sessão, erro do receptor)", Fn: a.castLog, Body: "CastEvent", Status: 204},
		{Method: "GET", Path: "/items/{id}/image", Level: user, Tag: "arquivos", Summary: "Imagem do item (maxWidth, maxHeight)", Fn: a.image},
		{Method: "GET", Path: "/hidden", Level: admin, Tag: "escondidos", Summary: "Lista o que foi escondido (caminho original, quando, quem, tipo)", Fn: a.listHidden},
		{Method: "POST", Path: "/hidden/{id}/restore", Level: admin, Tag: "escondidos", Summary: "Devolve pro lugar de origem (exige writable)", Fn: a.restoreHidden, Status: 204},
		{Method: "DELETE", Path: "/hidden/{id}", Level: admin, Tag: "escondidos", Summary: "Apaga de vez do disco (só admin; exige writable)", Fn: a.purgeHidden, Status: 204},

		{Method: "GET", Path: "/lists", Level: user, Tag: "listas", Summary: "Listas do usuário", Fn: a.listLists},
		{Method: "POST", Path: "/lists", Level: user, Tag: "listas", Summary: "Cria lista", Fn: a.createList, Body: "NewList", Status: 201},
		{Method: "GET", Path: "/lists/{id}", Level: user, Tag: "listas", Summary: "Lista com os itens", Fn: a.getList},
		{Method: "PATCH", Path: "/lists/{id}", Level: user, Tag: "listas", Summary: "Renomeia ou muda a lista", Fn: a.patchList, Body: "ListPatch"},
		{Method: "DELETE", Path: "/lists/{id}", Level: user, Tag: "listas", Summary: "Apaga a lista", Fn: a.deleteList, Status: 204},
		{Method: "POST", Path: "/lists/{id}/items", Level: user, Tag: "listas", Summary: "Põe itens na lista", Fn: a.addListItems, Body: "ItemIDs"},
		{Method: "DELETE", Path: "/lists/{id}/items/{itemId}", Level: user, Tag: "listas", Summary: "Tira um item da lista", Fn: a.removeListItem, Status: 204},
		{Method: "PUT", Path: "/lists/{id}/order", Level: user, Tag: "listas", Summary: "Reordena a lista", Fn: a.orderList, Body: "ItemIDs"},

		{Method: "GET", Path: "/youtube", Level: user, Tag: "youtube", Summary: "Conta do YouTube: conectada, última sincronização, erro, quantos canais e vídeos", Fn: a.youtube(youtubeAPI.status)},
		{Method: "POST", Path: "/youtube/login", Level: user, Tag: "youtube", Summary: "Link do Google pra conectar a conta (vale 10 minutos)", Fn: a.youtube(youtubeAPI.login)},
		{Method: "GET", Path: "/youtube/callback", Level: public, Tag: "youtube", Summary: "Volta do login do Google: página que pede a confirmação", Fn: a.youtube(youtubeAPI.callback)},
		{Method: "POST", Path: "/youtube/callback", Level: public, Tag: "youtube", Summary: "Confirmação da página acima: conclui o login", Fn: a.youtube(youtubeAPI.confirm)},
		{Method: "PUT", Path: "/youtube/account", Level: user, Tag: "youtube", Summary: "Conecta com um refresh token já emitido pro mesmo app do Google", Fn: a.youtube(youtubeAPI.connect), Body: "YouTubeToken", Status: 204},
		{Method: "DELETE", Path: "/youtube/account", Level: user, Tag: "youtube", Summary: "Desconecta a conta e apaga o que era dela", Fn: a.youtube(youtubeAPI.disconnect), Status: 204},
		{Method: "POST", Path: "/youtube/sync", Level: user, Tag: "youtube", Summary: "Sincroniza agora, em segundo plano", Fn: a.youtube(youtubeAPI.sync), Status: 202},
		{Method: "GET", Path: "/youtube/channels", Level: user, Tag: "youtube", Summary: "Canais da conta", Fn: a.youtube(youtubeAPI.channels)},
		{Method: "GET", Path: "/youtube/videos", Level: user, Tag: "youtube", Summary: "Vídeos dos canais, do mais novo pro mais antigo (q, channel, days, shorts=1, limit, offset)", Fn: a.youtube(youtubeAPI.videos)},
		{Method: "GET", Path: "/youtube/playlists", Level: user, Tag: "youtube", Summary: "Playlists da conta", Fn: a.youtube(youtubeAPI.playlists)},
		{Method: "GET", Path: "/youtube/playlists/{id}", Level: user, Tag: "youtube", Summary: "Playlist com os vídeos", Fn: a.youtube(youtubeAPI.playlist)},
		{Method: "POST", Path: "/youtube/playlists/{id}/videos", Level: user, Tag: "youtube", Summary: "Salva um vídeo na playlist (muda a conta do YouTube)", Fn: a.youtube(youtubeAPI.add), Body: "YouTubeVideo"},
		{Method: "DELETE", Path: "/youtube/playlists/{id}/videos/{videoId}", Level: user, Tag: "youtube", Summary: "Tira um vídeo da playlist (muda a conta do YouTube)", Fn: a.youtube(youtubeAPI.remove), Status: 204},
	}
}

//go:embed swagger/swagger-ui-bundle.js swagger/swagger-ui.css swagger/LICENSE
var swaggerFS embed.FS

const docsHTML = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>arkflix-server API</title>
<link rel="stylesheet" href="docs/swagger-ui.css"></head>
<body><div id="swagger"></div>
<script src="docs/swagger-ui-bundle.js"></script>
<script src="docs/init.js"></script></body></html>`

const docsInit = `window.ui = SwaggerUIBundle({url: "openapi.json", dom_id: "#swagger", deepLinking: true, validatorUrl: null});`

// GET /docs
func (a *api) docs(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write([]byte(docsHTML))
}

// GET /docs/{file}
func (a *api) docsFile(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	name := r.PathValue("file")
	if name == "init.js" {
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Write([]byte(docsInit))
		return
	}
	sub, _ := fs.Sub(swaggerFS, "swagger")
	if strings.ContainsAny(name, "/\\") {
		fail(w, http.StatusNotFound, "não encontrado")
		return
	}
	b, err := fs.ReadFile(sub, name)
	if err != nil {
		fail(w, http.StatusNotFound, "não encontrado")
		return
	}
	switch {
	case strings.HasSuffix(name, ".js"):
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	case strings.HasSuffix(name, ".css"):
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
	default:
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	}
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(b)
}
