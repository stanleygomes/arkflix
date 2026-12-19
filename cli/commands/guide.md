# arkflix CLI for agents

Everything here works without a terminal. Put `--json` after the command
(`arkflix media search x --json`) or set `ARKFLIX_JSON=1`.

- Success: the result as JSON on stdout (the server's own JSON for API commands).
- Failure: `{"error": "...", "exit": N}` on stderr, nothing on stdout.
- Exit codes: `0` ok, `1` error, `2` usage (missing flag, `--yes` needed), `3` partial.
- Nothing asks questions with `--json`; secrets come from stdin (`--password-stdin`).

## Connect (once per machine)

```bash
arkflix config set ssh <host>     # a Host from ~/.ssh/config, user@host, or "local"
arkflix login                     # API token created on the server over SSH, no password
arkflix whoami --json
```

`ssh: local` = the CLI runs on the server itself. The address comes from the
server install: a domain = HTTPS; no domain = `127.0.0.1` (local) or an SSH
tunnel opened per command. Without SSH: `arkflix login --url https://media.example.com
--user NAME --password-stdin`. In a container or CI, skip files entirely:
`ARKFLIX_URL=https://... ARKFLIX_TOKEN=ark_... arkflix ...` (create one with
`arkflix tokens new "agent"`).

## Read

```bash
arkflix status --json                          # libraries, scan, metadata, sessions
arkflix metrics --json                         # process, db, disks, counts, users,
                                               # bytes by kind/library, largest items
arkflix metrics --disk --json                  # + real folder sizes (libraries, hidden, caches; slow)
arkflix metrics --containers --json            # + docker stats (SSH)
arkflix media search "text" --json             # {total, items:[{id, kind, name, year, ...}]}
arkflix media search --kind rom --platform snes --limit 500 --offset 0 --json
arkflix media search --parent <series-id> --json   # seasons; again for episodes
arkflix media info <id> --json
arkflix media platforms --json
arkflix media hidden --json
arkflix users --json
arkflix lists --json ; arkflix lists show <id> --json
arkflix tokens --json
arkflix server status ; arkflix server logs -n 200   # containers (SSH)
```

Kinds: movie, series, season, episode, artist, album, track, platform, rom, firmware.

## Change

```bash
arkflix scan --wait --json
arkflix media upload <file>... --kind movie --title "Name" --year 1999 --json
arkflix media upload <file> --kind episode --series "Show" --season 1 --episode 2
arkflix media upload <file> --kind rom --platform snes
arkflix media upload <file> --kind subtitle --item <id> --lang pt-BR
arkflix media refresh <id>
arkflix media hide <id> --yes            # reversible: media restore <hidden-id>
arkflix media purge <hidden-id> --yes    # deletes from disk, no way back
arkflix users add NAME --generate --json # the password is in the output, once
arkflix users passwd NAME --generate --json
arkflix users role NAME admin|user
arkflix users rm NAME --yes
arkflix lists new "Name" ; arkflix lists add <list> <item>... ; arkflix lists remove <list> <item>
arkflix tokens new "name" ; arkflix tokens revoke <id>
```

Bulk media from a local drive goes over SSH, not the API: `arkflix sync --dry-run`
first, then `arkflix sync` (never deletes). `arkflix games <dir>` and `arkflix
music <url>` detect, convert and send.

## Rules

- Destructive commands need `--yes`; ask the human before `purge`, `users rm`
  and `tokens revoke` of a token that is not yours.
- Never print or store a token or password outside the CLI's own files.
- Admin-only commands return 403 for a regular user: say so, don't retry.
- `--help` on any command is the source of truth for flags.
