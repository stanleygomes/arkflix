# arkflix: instructions for agents

Read the [README](README.md) first. Detail lives in `cli/README.md`,
`desktop/README.md` and `server/README.md`; the root README stays short.

## Product direction

One server (`server/`) replaces Jellyfin, Navidrome and RomM: a single core,
the three compatible APIs and its own API. The apps (web in `web/`, desktop in
`desktop/`) and the CLI (`cli/`) talk to arkflix-server; the old services are
only a fallback. Personal and portfolio project: README and code must be
presentable. Changed the state of a part? Update the README table.

## No infrastructure in this repo (it is public)

Never write an IP, real domain, hostname, key, token, real `.env`, server
path, hosting project name or the names of the owner's other projects.
Examples use `example.com`/`localhost`. Server-specific values belong to the
user's machine (`~/.config/arkflix/cli.json`), never to the repo. Before every
push: `make check-infra` (`bin/sem-infra.sh`; only generic placeholders pass).

## Makefile = development only

`make` targets build, run locally, lint and test. Anything a user does
(install, start the server, set the admin password, install emulators) is a
CLI command (`arkflix ...`) or the installer (`install.sh`: desktop, `--cli` or `--server`).
Docs show `make` only in development sections.

## CLI (cli/)

- Go module with Cobra; output with lipgloss, prompts with huh (theme in
  `internal/ui`, the app palette). `commands/` has one file per command;
  shared code lives in `internal/` (see `cli/README.md`).
- Two binaries, same CLI: `cli/cmd/arkflix` (pure Go, for machines that only
  send media and for servers) and the desktop app, which dispatches
  `arkflix <command>` to the CLI and adds `emulators`.
- Output: summary on stdout, progress on stderr, plain text outside a terminal.
  Exit codes 0/1/2/3 (ok, error, usage, partial).
- Server data (status, metrics, library, users, lists, tokens) goes through
  the API (`internal/api`, token from `arkflix login`); SSH is only for files
  (rsync, sshfs) and Docker. A new server feature = an `/api/v1` route + a CLI
  command, never SSH into the database.
- Every API command honors `--json` (the server's JSON on stdout, `{"error"}`
  on stderr), never prompts with `--json`, and destructive ones need `--yes`.
  New command? Add it to `commands/guide.md` (`arkflix guide`, for agents).
- Anything that writes to the server takes `--dry-run`; sync never deletes.
- Tests never touch the network or SSH: use the fake runner
  (`commands/commands_test.go`). Changed the CLI? `make check-cli`.

## Emulators

- Emulators are not code in this repo: Flathub Flatpaks (RetroArch, PPSSPP,
  PCSX2) and libretro buildbot cores (`arkflix emulators`). Never build an
  emulator here. Build output goes to `build/`, outside git.
- Do not touch the Flatpak folders (`~/.var/app/...`) or `~/ES-DE`: they hold
  the owner's real saves and config (the app only reads `~/ES-DE`). Exceptions:
  `internal/emuinstall` (`arkflix emulators` and the "Install emulators"
  button) installs emulators and cores (only the test folders with
  `--fixture`), and `internal/emucfg` adjusts only the PPSSPP and PCSX2
  menu/exit shortcuts (with backup). RetroArch's own file is never written:
  everything goes through `--appendconfig`, with `config_save_on_exit = "false"`.
- `make deps` needs sudo: ask the owner to run it (`! make deps`).

## Desktop (desktop/)

- One Go binary: the Wails window opens the embedded `web/` build
  (`desktop/webui`, `make desktop-web`) and the core (`desktop/internal`)
  handles this PC. There is no separate UI: a new desktop screen is React in
  `web/` (the "This PC" tab in Games), shown only inside the app through
  `web/src/lib/desktop.ts` (`useDesktop`, `desktopCall`).
- Exported `core.Service` methods are the API (`POST /api/call/<Method>`, with
  `X-Arkflix: 1`): do not export a method the web should not call. Events:
  `arkflix:event` (Wails runtime) in the window, `/api/events` with `--web`.
- Game, metadata and save sources are interfaces (`GameSource`,
  `MetaProvider`, `SaveStore`). The RomM server lives in `internal/romm`
  (client) and `internal/core/remote.go`; never couple remote code into local
  packages. A web game becomes the PC one via
  `LocalGame(romID, platform_fs_slug, fs_name)`.
- Never store a password: the web sign-in links the games account to the app
  (`ConnectRemote`), which trades it for a device token. Test with the fake
  RomM (`fixture.FakeRomM`, at `/fake-romm` with `--fixture --test`; supports
  Range, slow with `ARKFLIX_FAKE_ROMM_SLOW=<ms>`). Download queue in
  `internal/core/downloads.go`.
- Cinema, Music, Chromecast and profiles still have Go code in the core
  (`watch.go`, `music.go`, `cast.go`, `internal/jellyfin`, `internal/subsonic`)
  without a screen: in the app, Cinema and Music are the plain web. The
  `jellyfin` and `subsonic` clients still back the server compatibility test
  (`internal/compat`).
- Changed the app? `make check-desktop` (Go with race, web end-to-end inside
  the app in `web/e2e` with axe, window). New or changed screen = a test in
  `web/e2e` plus `axe(page, ...)` on it.

## Web (web/)

- React 19 + Vite + Tailwind 4 + Vitest. `music/`, `games/`, `cinema/` are
  direct clients of Navidrome/Subsonic, RomM and Jellyfin (and arkflix-server).
- Single entry on the home page (`pages/HomePage.tsx`, `lib/accounts.ts`):
  always Arkflix (one account, three sign-ins). Jellyfin, Navidrome and RomM
  keep their native auth, without a selector: only `/entrar?tipo=<kind>` opens
  them (an expired session links there). The password is only sent at sign-in;
  tokens are stored (Subsonic: `md5(password+salt)` in `lib/md5.ts`). The home
  page reads the latest release (`lib/release.ts`) for the download link.
- On phones the app menu is the bottom capsule (`components/Dock.tsx`): tabs, with the
  mini player docked on top. `Shell` publishes the tabs (`app.tabs`); menu entries
  that are not tabs show up as shortcuts on the app's home.
- Visual: tokens in `src/styles/theme.css`, noemi-ui copied into
  `src/styles/noemi-ui/` (`base` layer; the web depends on no other repo).
- `ARKFLIX_WEB_BASE` (`/` or `/app/`) sets the base path. Changed the web?
  `make web-check`.

## Infrastructure (infra/)

- Everything that runs on a server lives in `infra/`: `Dockerfile`,
  `compose.yml` and the reverse proxy (`proxy/Caddyfile`). The CLI only fills
  `.env`/`server.env` and runs it; never generate compose or proxy config in Go.
- The app never publishes a port; only the proxy does. Containers stay
  non-root, `cap_drop: [ALL]`, `no-new-privileges`, with memory limits.
- Generic values only (`example.com`); per-server values go in `.env` on the
  server. Changed it? `make check-infra` and an `arkflix server up` test.

## Server (server/)

- `arkflix-server` replaces Jellyfin, Navidrome and RomM by speaking all three
  APIs (read `server/README.md`). It only reads the media folders and writes
  only to `--data`. Users install it with `arkflix server up`.
- Core in `internal/{store,auth,library,media}`; each API in its own package
  (`internal/api/{jellyfin,subsonic,romm}`), with its own tables via
  `store.Register`. Never copy Jellyfin/Navidrome/RomM code (GPL/AGPL).
- Changed the server? `make check-server` (includes the app clients against
  the binary). `server/` commits do not enter the app changelog.

## Visual and dependencies

- The desktop has no visual of its own: it is the web's. The CLI uses the same
  palette. Accessibility is a requirement: AA contrast, accessible name
  containing the visible text, focus always visible, keyboard navigable.
- New dependency (Go, npm or Docker image): exact version, published at least
  two weeks ago.

## Git: commit + push always

Every iteration that changes a file ends with a commit and a push **straight to
`master`**: no asking, no branch, no PR (owner's decision, 2026-12-10). Work
in steps also goes to `master`. Only the step that completes a change uses
`feat`/`fix`/`perf`, which set the next release version; earlier steps use
`refactor`, `test` or `chore`.

- Before answering: `git status`, `git add` only what you changed, commit,
  `git push` to `master`. Never a blind `git add -A`.
- Conventional Commits **in Portuguese**, imperative, 72 columns per line, no
  emoji, no Co-Authored-By. One commit per logical change.
- Push failed? Tell the owner. Never `--force`.
- Releases are **manual** (Actions > release > Run workflow; empty version =
  automatic from commit types). Only commits touching `desktop/`, `web/` or
  `cli/` count: `feat` = minor, `fix`/`perf` = patch.
- The web app deploy is **manual** too (Actions > deploy-web; `dry_run` only
  checks). Account and project come from GitHub secrets; logs are public, so
  `deploy_web.py` never prints an address, an id or an API response.
- `make release-binaries` publishes binaries to GitHub: only when the owner asks.
