# arkflix

**Sua mídia preservada. A bordo, a salvo.**

[![release](https://img.shields.io/github/v/release/stanleygomes/arkflix?sort=semver)](https://github.com/stanleygomes/arkflix/releases)

Um servidor de mídia só, no lugar de três: **Jellyfin** (filmes e séries),
**Navidrome** (música) e **RomM** (jogos). Um núcleo junta todo o acervo e
expõe as três APIs, então qualquer cliente desses serviços continua
funcionando. Por cima, um app web e um app desktop próprios.

![Tela inicial do arkflix](site/img/inicio.webp)

## Peças

```text
clientes Jellyfin · Subsonic · RomM · apps arkflix (web e desktop)
                              │
arkflix-server ── APIs: /        Jellyfin
                        /rest    Subsonic (Navidrome)
                        /api     RomM
                        /arkflix/api  própria
               └─ núcleo: store · auth · library · media
```

| Peça | Pasta | Estado |
| --- | --- | --- |
| Servidor (núcleo + 3 APIs) | [`server/`](server/README.md) | em construção; ainda não substitui os três |
| App desktop (Linux, Windows, macOS) | [`app/`](app/README.md) | funciona com Jellyfin, Navidrome e RomM; jogos locais com emuladores |
| App web | ainda no repo do solomon (`blog/frontend`) | provisório: vem pra cá |
| Página de download | [`site/`](site/) | no ar |

## Roteiro

1. Servidor cobrindo as três APIs o bastante pros clientes do dia a dia.
2. Migrar os dados dos três (`server/README.md`, seção Migração) e desligá-los.
3. Trazer o app web pra este repo, falando com o servidor.
4. Apps web e desktop usando só a API do arkflix.

## Rodar

```bash
make server && build/arkflix-server --help   # servidor
make run                                     # app desktop
make check                                   # testes
```

Instalar o app: [releases](https://github.com/stanleygomes/arkflix/releases/latest)
ou `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh | bash`.

## Licença

Código próprio ainda sem licença definida. Não copia código do Jellyfin,
Navidrome nem RomM. ROMs e BIOS não vêm com o projeto.
