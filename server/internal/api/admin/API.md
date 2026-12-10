# API do arkflix (`/api/v1`)

API própria do arkflix-server, além das três compatíveis (Subsonic em `/music`,
Jellyfin em `/cinema`, RomM em `/games`). O contrato vive no próprio servidor:

- `GET /api/v1/openapi.json`: OpenAPI 3, gerado da mesma tabela que monta as rotas
  (`routes.go`). Um teste confere que toda rota registrada está lá.
- `GET /api/v1/docs`: Swagger UI, com os arquivos embutidos no binário (sem CDN).

Não edite este arquivo pra listar rota: mude `routes.go` e o OpenAPI acompanha.

## Convenções

- JSON em camelCase, datas RFC 3339 (UTC; `null` = nunca/sem data).
- Erro: status HTTP + `{"error": "mensagem em português"}`.
- Login: qualquer token que o servidor já emite (Jellyfin em `/cinema`, RomM em
  `/games`, Subsonic em `/music`), por `Authorization: Bearer <token>`,
  `X-Emby-Token`, `Authorization: MediaBrowser ..., Token="<token>"` ou
  `?api_key=<token>` (pra `<img src>`). Sem token: `401`; rota de admin com
  usuário comum: `403`.

## Escondidos

`POST /items/{id}/hide` (admin, exige `--writable`) move o item pra pasta de
escondidos (`--hidden`) e registra. Nada é apagado.

- `GET /hidden`: `{items: [{id, itemId, kind, name, library, paths, hiddenAt, hiddenBy}], writable}`;
  `paths` são os caminhos originais, relativos à pasta da biblioteca.
- `POST /hidden/{id}/restore`: devolve pro lugar de origem (`409` se já existe
  algo lá) e roda o scan.
- `DELETE /hidden/{id}`: apaga de vez do disco. Só admin, exige `--writable`.
