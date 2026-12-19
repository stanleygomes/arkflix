# arkflix CLI

Manage the library from the terminal: convert video to what a Chromecast plays,
download music and movies, send ROMs, sync an external drive, back up emulator
saves, and install or administer `arkflix-server`.

```bash
curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/cli/install.sh | bash
arkflix config      # asks for the SSH server and folders, tests the connection
arkflix help
```

## Commands

| Group | Commands |
| --- | --- |
| Library on the external drive | `library`, `convert`, `optimize` |
| Download and send | `download`, `movie`, `music`, `lyrics`, `games` |
| Sync with the server | `sync`, `saves`, `mount`, `umount`, `health` |
| Install and administer the server | `server up`, `server status`, `server logs`, `server stop`, `server password`, `server users` |
| Setup | `config`, `doctor`, `emulators` (desktop app only) |

Every command has `--help` with examples. Commands that write to the server
accept `--dry-run`, and nothing is ever deleted on either side.

## Configuration

`~/.config/arkflix/cli.json` (`ARKFLIX_CLI_CONFIG` overrides), mode 600, never
in git. `ssh` is a host from `~/.ssh/config`, `user@host`, or `local` when the
CLI runs on the server itself. `arkflix config set <key> <value>` changes one
value; `arkflix config show` tests each one.

Exit codes: `0` ok, `1` error, `2` usage, `3` partial failure.

## Server

`arkflix server up` runs over SSH (or locally) and:

1. installs Docker if missing (apt);
2. creates the media folders (`Movies`, `Shows`, `musicas`, `jogos`, `saves`);
3. writes `compose.yml`, the `Caddyfile` and `server.env` (600, admin password) to `/opt/arkflix`;
4. builds the image from this repo (or pulls `--image`) and starts it;
5. waits for `/health` and prints the address and the first password.

With `--domain`, Caddy serves HTTPS (Let's Encrypt). Without it, the port stays
on `127.0.0.1` (use an SSH tunnel or `--public`). Running it again updates the
server and keeps the options and the password.

## Layout

```text
cmd/arkflix/      standalone binary (pure Go, no cgo)
commands/         one file per command
internal/app      shared context: config, output, ssh/rsync, setup wizard
internal/config   cli.json
internal/ui       lipgloss styles, spinner, huh theme
internal/run      process runner (faked in tests)
internal/media    Chromecast video rules, file helpers
internal/games    console detection, 7z, CHD, .cue
internal/lyrics   LRCLIB and audio tags
internal/stack    server compose.yml and Caddyfile templates
internal/sysinfo  mount point and disk usage per OS
```

`make check-cli` runs gofmt, vet, tests with race and cross-builds.
