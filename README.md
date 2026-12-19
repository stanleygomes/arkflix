# arkflix

**Your media, preserved. On board and safe.**

[![release](https://img.shields.io/github/v/release/stanleygomes/arkflix?sort=semver)](https://github.com/stanleygomes/arkflix/releases)

One media server instead of three: **Jellyfin** (movies and shows), **Navidrome**
(music) and **RomM** (games). It speaks all three APIs, so their existing
clients keep working, and ships its own web app, desktop app and CLI.

![Games in the desktop app](docs/img/desktop.webp)

## Install

| What | Command |
| --- | --- |
| Desktop app + CLI (Linux) | `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh \| bash` |
| CLI only (send media to a server) | `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/cli/install.sh \| bash` |
| Server + CLI (on the server itself) | `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/cli/install.sh \| bash -s -- --server --domain media.example.com` |

Windows and macOS installers are on the [releases](https://github.com/stanleygomes/arkflix/releases/latest) page.
Running a command again updates it.

## Use

```bash
arkflix                          # opens the desktop app
arkflix config                   # first run: pick the SSH server and folders
arkflix server up                # install/update the server (Docker, HTTPS with --domain)
arkflix server password          # change the admin password
arkflix music <youtube|spotify>  # download and send music, with lyrics
arkflix games ~/new-games        # detect each console and send the ROMs
arkflix sync                     # external drive <-> server (never deletes)
arkflix help                     # everything, grouped
```

Nothing about your server lives in this repo: the CLI keeps the SSH host and
folders in `~/.config/arkflix/cli.json`. Movie and show artwork come from TMDB
(`arkflix server up --tmdb-key KEY`, free at themoviedb.org).

## Parts

```text
Jellyfin · Subsonic · RomM clients · arkflix web, desktop and CLI
                              │
arkflix-server ── /cinema  Jellyfin API     /games   RomM API
                  /music   Subsonic API     /api/v1  own API (OpenAPI at /api/v1/docs)
                  /app/    web app          core: store · auth · library · media
```

| Part | Folder | Status |
| --- | --- | --- |
| Server (core + 3 APIs) | [`server/`](server/README.md) | runs alongside the three; `import` migrates their data |
| Web app (single sign-in; Games, Cinema, Music; admin) | [`web/`](web/) | working |
| Desktop app (Linux, Windows, macOS) | [`desktop/`](desktop/README.md) | working; plays, downloads and installs emulators |
| CLI (library, uploads, sync, server admin) | [`cli/`](cli/README.md) | working; also built into the desktop app |

## Roadmap

1. Server covering the three APIs: done.
2. Import users, lists, progress, saves and art from the three: done.
3. Web and desktop talking only to arkflix-server: done.
4. Retire the three: once third-party clients are stable on arkflix-server.

## Development

```bash
make help           # every development target
make check          # server, CLI, web and desktop
make dev            # local API + web in dev mode (http://localhost:5173)
make desktop run    # build and open the desktop app
make cli            # build the standalone CLI into build/arkflix-cli
```

Contributions follow [AGENTS.md](AGENTS.md).

## License

Own code, license not yet defined. No code is copied from Jellyfin, Navidrome
or RomM. ROMs and BIOS files are not included.
