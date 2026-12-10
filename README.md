# arkflix

**Sua mídia preservada. A bordo, a salvo.**

[![release](https://img.shields.io/github/v/release/stanleygomes/arkflix?sort=semver)](https://github.com/stanleygomes/arkflix/releases)

Um servidor de mídia só, no lugar de três: **Jellyfin** (filmes e séries),
**Navidrome** (música) e **RomM** (jogos). Um núcleo junta todo o acervo e
expõe as três APIs, então qualquer cliente desses serviços continua
funcionando. Por cima, um app web e um app desktop próprios.

![Tela inicial do arkflix](docs/img/inicio.webp)

## Subir

```bash
ARKFLIX_SERVER_ADMIN_PASSWORD=troque-esta-senha make up   # http://localhost:8097/app/
```

Sobe API + web num contêiner (Docker Compose, [`compose.example.yml`](compose.example.yml)):
a mídia vem de `./midia` (só leitura) e os dados ficam em `./dados`. `make down` derruba.
Sem Docker: `make dev` (API local + web em modo dev). `make help` lista o resto.
Capas e sinopses de filmes e séries vêm do TMDB: passe `ARKFLIX_SERVER_TMDB_KEY`
(grátis em themoviedb.org); jogos e música não precisam de chave.

## Peças

```text
clientes Jellyfin · Subsonic · RomM · apps arkflix (web e desktop)
                              │
arkflix-server ── APIs: /cinema   Jellyfin
                        /music    Subsonic (Navidrome)
                        /games    RomM
                        /api/v1   própria (OpenAPI em /api/v1/docs)
                        /app/     web (build servido pelo próprio servidor)
               └─ núcleo: store · auth · library · media
```

| Peça | Pasta | Estado |
| --- | --- | --- |
| Servidor (núcleo + 3 APIs) | [`server/`](server/README.md) | funciona ao lado dos três (lê as mesmas pastas); migração de dados em `import` |
| Web: login único (Arkflix, Jellyfin, Navidrome, RomM); Games, Cinema e Music; perfil = conta | [`web/`](web/) | funciona; é onde fica a administração (usuários, envio, metadados) |
| App desktop (Linux, Windows, macOS) | [`desktop/`](desktop/README.md) | funciona com o servidor ou os três; só consome (sem administração); jogos locais com emuladores |

## Roteiro

1. Servidor cobrindo as três APIs: feito, rodando ao lado dos três.
2. Importar usuários, listas, progresso, saves e capas dos três (`import`): feito.
3. Web e desktop falando só com o servidor do arkflix: feito (o login único aceita).
4. Desligar os três: quando os clientes de terceiros estiverem estáveis no servidor.

## Desenvolver

```bash
make check          # servidor, web, desktop e emuladores
make check-server   # só o servidor (Go)
make web-check      # só o web (tipos, Vitest, build)
make desktop && make run   # compila e abre o app desktop
```

O web fica em qualquer hospedagem estática (reescreva tudo pra `index.html`);
`ARKFLIX_WEB_BASE=/app/` ajusta o caminho base. Se o web e a API ficarem em
endereços diferentes, libere a origem com `--cors-origin` (`server/README.md`).

Instalar o app: [releases](https://github.com/stanleygomes/arkflix/releases/latest)
ou `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh | bash`.

## Licença

Código próprio ainda sem licença definida. Não copia código do Jellyfin,
Navidrome nem RomM. ROMs e BIOS não vêm com o projeto.
