# infra

What runs on an arkflix server, in Docker:

| File | What |
| --- | --- |
| `Dockerfile` | `arkflix-server` image (API + web app); build context = repo root |
| `compose.yml` | the app (no published port) behind the proxy, hardened containers |
| `proxy/Caddyfile` | reverse proxy: HTTPS with automatic certificates, security headers |
| `.env.example` | options: domain, listen addresses, folders, image |
| `server.env.example` | secrets: admin user and password, TMDB key, YouTube (Google) client |

## With the CLI (recommended)

```bash
arkflix server up --domain media.example.com   # HTTPS on 80/443
arkflix server up                              # proxy on 127.0.0.1:8080 only
```

It downloads this folder from the chosen `--ref` to `/opt/arkflix/src`, writes
`/opt/arkflix/.env` and `/opt/arkflix/server.env` (600) and runs compose.

## By hand

```bash
cp .env.example .env && cp server.env.example server.env && chmod 600 server.env
# edit both: ARKFLIX_SITE=media.example.com, ARKFLIX_HTTP_BIND=80, ARKFLIX_HTTPS_BIND=443
docker compose up -d --build
```

The domain's DNS must point to the server before the first start, so Let's
Encrypt can issue the certificate. Without a domain, reach the app with
`ssh -L 8080:127.0.0.1:8080 <server>` and open `http://127.0.0.1:8080/app/`.
