package admin

import (
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/stanleygomes/arkflix/server/internal/auth"
)

var schemas = map[string]any{
	"Error":        obj(map[string]any{"error": str()}),
	"Login":        obj(map[string]any{"username": str(), "password": str(), "name": str()}),
	"NewToken":     obj(map[string]any{"name": str()}),
	"NewUser":      obj(map[string]any{"name": str(), "password": str(), "admin": map[string]any{"type": "boolean"}}),
	"UserPatch":    obj(map[string]any{"password": str(), "admin": map[string]any{"type": "boolean"}}),
	"NewList":      obj(map[string]any{"name": str(), "comment": str(), "public": map[string]any{"type": "boolean"}}),
	"ListPatch":    obj(map[string]any{"name": str(), "comment": str(), "public": map[string]any{"type": "boolean"}}),
	"ItemIDs":      obj(map[string]any{"ids": map[string]any{"type": "array", "items": str()}}),
	"YouTubeToken": obj(map[string]any{"refreshToken": str()}),
	"YouTubeVideo": obj(map[string]any{"video": str()}),
	"CastEvent":    obj(map[string]any{"event": str(), "itemId": str(), "data": map[string]any{"type": "object"}}),
}

func str() map[string]any { return map[string]any{"type": "string"} }
func obj(props map[string]any) map[string]any {
	return map[string]any{"type": "object", "properties": props}
}

// spec monta o OpenAPI 3 a partir da tabela de rotas.
func (a *api) spec() map[string]any {
	paths := map[string]any{}
	for _, rt := range a.routes() {
		item, _ := paths[rt.Path].(map[string]any)
		if item == nil {
			item = map[string]any{}
			paths[rt.Path] = item
		}
		status := rt.Status
		if status == 0 {
			status = 200
		}
		resp := map[string]any{}
		code := http.StatusText(status)
		resp[strconv.Itoa(status)] = map[string]any{"description": code}
		resp["default"] = map[string]any{"description": "erro", "content": map[string]any{"application/json": map[string]any{"schema": ref("Error")}}}
		op := map[string]any{"tags": []string{rt.Tag}, "summary": rt.Summary, "responses": resp}
		var params []any
		for _, p := range pathParams(rt.Path) {
			params = append(params, map[string]any{"name": p, "in": "path", "required": true, "schema": str()})
		}
		if len(params) > 0 {
			op["parameters"] = params
		}
		switch {
		case rt.Body != "":
			op["requestBody"] = map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{"schema": ref(rt.Body)}}}
		case rt.Multipart:
			op["requestBody"] = map[string]any{"required": true, "content": map[string]any{"multipart/form-data": map[string]any{"schema": map[string]any{"type": "object"}}}}
		}
		if rt.Level != public {
			op["security"] = []any{map[string]any{"bearer": []any{}}}
		}
		if rt.Level == admin {
			op["description"] = "Só administrador."
		}
		item[strings.ToLower(rt.Method)] = op
	}
	return map[string]any{
		"openapi": "3.0.3",
		"info": map[string]any{
			"title": "arkflix-server", "version": a.d.Version,
			"description": "API própria do arkflix-server. As APIs compatíveis (Subsonic em /music, Jellyfin em /cinema, RomM em /games) seguem o contrato dos projetos originais.",
		},
		"servers": []any{map[string]any{"url": Prefix}},
		"tags":    tagList(),
		"paths":   paths,
		"components": map[string]any{
			"schemas": schemas,
			"securitySchemes": map[string]any{"bearer": map[string]any{
				"type": "http", "scheme": "bearer",
				"description": "Token de API (POST /auth/login) ou de qualquer login do servidor (Jellyfin em /cinema, RomM em /games, Subsonic em /music).",
			}},
		},
	}
}

func tagList() []any {
	seen := map[string]bool{}
	var out []string
	for _, rt := range (&api{}).routes() {
		if !seen[rt.Tag] {
			seen[rt.Tag] = true
			out = append(out, rt.Tag)
		}
	}
	sort.Strings(out)
	res := make([]any, 0, len(out))
	for _, t := range out {
		res = append(res, map[string]any{"name": t})
	}
	return res
}

func ref(name string) map[string]any { return map[string]any{"$ref": "#/components/schemas/" + name} }

func pathParams(path string) []string {
	var out []string
	for {
		i := strings.Index(path, "{")
		if i < 0 {
			return out
		}
		j := strings.Index(path[i:], "}")
		out = append(out, path[i+1:i+j])
		path = path[i+j+1:]
	}
}

// GET /openapi.json
func (a *api) openapi(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	writeJSON(w, http.StatusOK, a.spec())
}
