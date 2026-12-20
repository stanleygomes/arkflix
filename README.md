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
| CLI only (send media to a server) | `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh \| bash -s -- --cli` |
| Server + CLI (on the server itself) | `curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh \| bash -s -- --server --domain media.example.com` |

Windows and macOS installers are on the [releases](https://github.com/stanleygomes/arkflix/releases/latest) page.
Running a command again updates it.

## Use

```bash
arkflix                          # opens the desktop app
arkflix config                   # first run: pick the SSH server and folders
arkflix server up                # install/update the server (see Infrastructure)
arkflix server password          # change the admin password
arkflix login                    # API token for this machine (over SSH, no password)
arkflix media search matrix      # the server's library; also status, metrics, users, lists
arkflix music <youtube|spotify>  # download and send music, with lyrics
arkflix games ~/new-games        # detect each console and send the ROMs
arkflix sync                     # external drive <-> server (never deletes)
arkflix help                     # everything, grouped
```

Nothing about your server lives in this repo: the CLI keeps the SSH host and
folders in `~/.config/arkflix/cli.json` and the API token in
`credentials.json` next to it. The server can be remote or the same machine
(`ssh: local`). Scripts and AI agents: every API command takes `--json`;
`arkflix guide` prints the full contract. Movie and show artwork come from TMDB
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
| Web app (single sign-in; Games, Cinema, Music, Videos from your YouTube channels; admin) | [`web/`](web/) | working |
| Desktop app (Linux, Windows, macOS) | [`desktop/`](desktop/README.md) | working; plays, downloads and installs emulators |
| CLI (library, uploads, sync, server admin) | [`cli/`](cli/README.md) | working; also built into the desktop app |

## Infrastructure

[`infra/`](infra/) holds everything that runs on the server, in Docker:

- `arkflix-server` (API + web app) publishes no port: only the proxy reaches it.
- Caddy is the reverse proxy: HTTPS with automatic Let's Encrypt certificates
  (no certbot), security headers, streaming-friendly timeouts.
- Without a domain, the proxy listens on `127.0.0.1` only (SSH tunnel).
- Containers run as a regular user, with no capabilities, `no-new-privileges`,
  memory limits and rotated logs. Secrets stay in `server.env` (600).

`arkflix server up` fetches `infra/` from the chosen version and runs it; plain
`docker compose` works too (see [`infra/README.md`](infra/README.md)).

## Technologies

| Part | Main technologies |
| --- | --- |
| Server | Go, SQLite, FFmpeg |
| Web app | React, TypeScript, Vite |
| Desktop app | Go, Wails (system webview), Flatpak emulators |
| CLI | Go, Cobra, Lip Gloss, Huh |
| Infrastructure | Docker Compose, Caddy |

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
