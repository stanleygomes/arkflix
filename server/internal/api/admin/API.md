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

## Token de API (CLI e agentes)

- `POST /auth/login {username, password, name?}` → `201 {id, name, token,
  user}`. Token `ark_...`, não expira, só vale na `/api/v1`. Dez senhas erradas
  por endereço em 10 min = `429`.
- `GET /tokens` lista os do usuário (sem o valor; `current` = o da chamada),
  `POST /tokens {name}` cria outro, `DELETE /tokens/{id}` revoga (`current` =
  o da chamada).
- Sem senha, de dentro do servidor: `arkflix-server token <usuário> [nome]`
  imprime um token novo (a CLI usa via `docker exec`).

## Acervo e métricas

- `GET /items?q=&kind=&parent=&platform=&limit=&offset=` → `{total, items}`.
  Sem `kind` nem `parent`: filmes, séries, artistas, álbuns e ROMs. `kind`
  aceita lista (`movie,series`).
- `GET /items/{id}`: detalhe; `path` (relativo à biblioteca) só pro admin.
- `GET /metrics` (admin): processo, banco, disco de cada pasta, contagem e
  bytes por tipo e por biblioteca, os 10 maiores filmes, séries, álbuns e
  consoles, usuários ativos nos últimos 15 min, tokens de API e o último scan.
  `?disk=1` mede as pastas de verdade (`folders`: bibliotecas, escondidos e
  cada pasta dos dados): percorre o disco, lento em acervo grande.

## Log de plays

- `GET /plays?user=&library=&days=&limit=` → `{items: [{id, at, userId, user,
  itemId, kind, library, name, event, position, client}]}`, do mais novo pro
  mais antigo. Cada um vê o seu; o admin vê todos, ou um com `user` (nome).
  `limit` padrão 100, até 1000.
- Entra sozinho: o scrobble do Subsonic (`submission=false` = `start`,
  `true` = `done`) e o start/stop do Jellyfin (`stop` com `position` em
  segundos). `name` é o da hora do play, e o log fica 1 ano.

## Escondidos

`POST /items/{id}/hide` (admin, exige `--writable`) move o item pra pasta de
escondidos (`--hidden`) e registra. Nada é apagado.

- `GET /hidden`: `{items: [{id, itemId, kind, name, library, paths, hiddenAt, hiddenBy}], writable}`;
  `paths` são os caminhos originais, relativos à pasta da biblioteca.
- `POST /hidden/{id}/restore`: devolve pro lugar de origem (`409` se já existe
  algo lá) e roda o scan.
- `DELETE /hidden/{id}`: apaga de vez do disco. Só admin, exige `--writable`.
