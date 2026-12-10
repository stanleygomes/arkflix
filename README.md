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

## Peças

```text
clientes Jellyfin · Subsonic · RomM · apps arkflix (web e desktop)
                              │
arkflix-server ── APIs: /        Jellyfin
                        /rest    Subsonic (Navidrome)
                        /api     RomM
                        /arkflix/api  própria
                        /app/    web (build servido pelo próprio servidor)
               └─ núcleo: store · auth · library · media
```

| Peça | Pasta | Estado |
| --- | --- | --- |
| Servidor (núcleo + 3 APIs) | [`server/`](server/README.md) | em construção; ainda não substitui os três |
| Web: login único (Arkflix, Jellyfin, Navidrome, RomM), Música, Jogos, Cinema | [`web/`](web/) | funciona; administração no web em migração |
| App desktop (Linux, Windows, macOS) | [`desktop/`](desktop/README.md) | funciona com Jellyfin, Navidrome e RomM; jogos locais com emuladores |

## Roteiro

1. Servidor cobrindo as três APIs o bastante pros clientes do dia a dia.
2. Migrar os dados dos três (`server/README.md`, seção Migração) e desligá-los.
3. Web e desktop falando só com o servidor do arkflix.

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
