# arkflix CLI

Manage the library from the terminal: convert video to what a Chromecast plays,
download music and movies, send ROMs, sync an external drive, back up emulator
saves, and install or administer `arkflix-server`.

```bash
curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh | bash -s -- --cli
arkflix config      # asks for the SSH server and folders, tests the connection
arkflix help
```

## Commands

| Group | Commands |
| --- | --- |
| Library on the external drive | `library`, `convert`, `optimize` |
| Download and send | `download`, `movie`, `music`, `lyrics`, `games` |
| Sync with the server | `sync`, `saves`, `mount`, `umount`, `health` |
| Server through the API | `login`, `logout`, `whoami`, `status`, `metrics`, `scan`, `media`, `users`, `plays`, `lists`, `youtube`, `tokens` |
| Install and administer the server | `server up`, `server status`, `server logs`, `server stop`, `server password`, `server users` |
| Setup | `config`, `doctor`, `guide`, `emulators` (desktop app only) |

Every command has `--help` with examples. Commands that write to the server
accept `--dry-run`, and nothing is ever deleted on either side.

## Configuration

`~/.config/arkflix/cli.json` (`ARKFLIX_CLI_CONFIG` overrides), mode 600, never
in git. `ssh` is a host from `~/.ssh/config`, `user@host`, or `local` when the
CLI runs on the server itself. `arkflix config set <key> <value>` changes one
value; `arkflix config show` tests each one.

Exit codes: `0` ok, `1` error, `2` usage, `3` partial failure.

## API and agents

`arkflix login` stores an API token (`ark_...`, revocable with `arkflix
tokens`) in `credentials.json` (600) next to `cli.json`. By default it is
created on the server over SSH (or locally with `ssh: local`), no password;
`--url ... --password` logs in through the API instead. The address comes from
`server up`: HTTPS with a domain, otherwise `127.0.0.1` locally or an SSH
tunnel opened per command. `ARKFLIX_URL` and `ARKFLIX_TOKEN` override the file.

Every API command takes `--json` (result on stdout, `{"error", "exit"}` on
stderr), never prompts with it, and destructive ones need `--yes`.
`arkflix guide` prints the contract and recipes for agents.

## Server

`arkflix server up` runs over SSH (or locally) and:

1. installs Docker if missing (apt);
2. creates the media folders (`Movies`, `Shows`, `musicas`, `jogos`, `saves`);
3. downloads [`infra/`](../infra/) from `--ref` to `/opt/arkflix/src` and writes
   `.env` (options) and `server.env` (600, admin password) next to it;
4. builds the image (or pulls `--image`) and starts the app behind the proxy;
5. waits for the health check and prints the address and the first password.

The app never publishes a port. With `--domain`, the proxy serves HTTPS on
80/443; without it, only `127.0.0.1:8080` (SSH tunnel) or the network with
`--public`. Running it again updates the server and keeps the options and the
password.

If `arkflix-server` or `arkflix-proxy` already runs from another compose
project (or `docker run`), it stops before touching anything.

## Layout

```text
cmd/arkflix/      standalone binary (pure Go, no cgo)
commands/         one file per command
internal/app      shared context: config, credentials, output (--json), ssh/rsync, tunnel, setup wizard
internal/api      HTTP client for /api/v1 (token, errors, multipart upload)
internal/config   cli.json
internal/ui       lipgloss styles, spinner, huh theme
internal/run      process runner (faked in tests)
internal/media    Chromecast video rules, file helpers
internal/games    console detection, 7z, CHD, .cue
internal/lyrics   LRCLIB and audio tags
internal/stack    server options -> infra/.env, admin password
internal/sysinfo  mount point and disk usage per OS
```

`make check-cli` runs gofmt, vet, tests with race and cross-builds.
