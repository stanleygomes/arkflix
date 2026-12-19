#!/usr/bin/env python3
"""Publica web/ (como está no HEAD) em produção na Vercel. Só biblioteca padrão.

Ambiente: VERCEL_TOKEN, VERCEL_TEAM_ID, VERCEL_PROJECT_ID (secrets do GitHub).
Uso: deploy_web.py [--force] [--dry-run]. Não publica se nada mudou desde o último
deploy: o hash do conteúdo vai no `meta` do deploy. O log é público: nunca imprima
endereço, id nem resposta da API.
"""

import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.vercel.com"
META = "webDigest"
CSP = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self' https://www.gstatic.com https://www.youtube.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' https: http://localhost:* http://127.0.0.1:* data: blob:",
        "media-src 'self' https: http://localhost:* http://127.0.0.1:* blob:",
        "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
        "font-src 'self'",
        "frame-src https://www.youtube-nocookie.com",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'none'",
    ]
)
CONFIG = {
    "rewrites": [{"source": "/(.*)", "destination": "/index.html"}],
    "headers": [
        {
            "source": "/(.*)",
            "headers": [
                {"key": "X-Content-Type-Options", "value": "nosniff"},
                {"key": "Referrer-Policy", "value": "no-referrer"},
                {"key": "Content-Security-Policy", "value": CSP},
            ],
        }
    ],
}


def env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        sys.exit(f"falta o secret {name}")
    return value


def call(step: str, method: str, path: str, query=None, data=None, headers=None) -> dict:
    params = urllib.parse.urlencode({**(query or {}), "teamId": env("VERCEL_TEAM_ID")})
    req = urllib.request.Request(
        f"{API}{path}?{params}",
        data=data,
        method=method,
        headers={"Authorization": f"Bearer {env('VERCEL_TOKEN')}", **(headers or {})},
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                body = resp.read()
            return json.loads(body) if body.startswith(b"{") else {}
        except urllib.error.HTTPError as err:
            sys.exit(f"{step}: a API respondeu HTTP {err.code}")
        except OSError:
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
    sys.exit(f"{step}: sem conexão com a API")


def committed() -> dict[str, bytes]:
    """Arquivos versionados de web/, do HEAD (nunca do disco)."""
    root = subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True)
    git = ["git", "-C", root.strip()]
    tree = subprocess.check_output([*git, "ls-tree", "-r", "-z", "HEAD", "web"], text=True)
    files = {}
    for entry in filter(None, tree.split("\0")):
        meta, name = entry.split("\t", 1)
        blob = [*git, "cat-file", "blob", meta.split()[2]]
        files[name.removeprefix("web/")] = subprocess.check_output(blob)
    return files


def digest_of(files: dict[str, bytes]) -> str:
    total = hashlib.sha256()
    for name, data in sorted(files.items()):
        total.update(name.encode() + b"\0" + hashlib.sha256(data).digest())
    return total.hexdigest()


def main() -> None:
    force, dry = "--force" in sys.argv[1:], "--dry-run" in sys.argv[1:]
    project = env("VERCEL_PROJECT_ID")
    name = call("projeto", "GET", f"/v9/projects/{project}")["name"]
    files = committed()
    files["vercel.json"] = json.dumps(CONFIG, indent=2).encode()
    digest = digest_of(files)

    query = {"projectId": project, "target": "production", "state": "READY", "limit": 1}
    last = call("último deploy", "GET", "/v6/deployments", query).get("deployments") or [{}]
    if not force and (last[0].get("meta") or {}).get(META) == digest:
        print("nada mudou desde o último deploy: não publiquei")
        return
    if dry:
        print(f"dry-run: acesso ok, {len(files)} arquivos seriam publicados")
        return

    uploads = []
    for rel, data in files.items():
        sha = hashlib.sha1(data).hexdigest()
        call("envio", "POST", "/v2/files", data=data, headers={"x-vercel-digest": sha})
        uploads.append({"file": rel, "sha": sha, "size": len(data)})
    body = {
        "name": name,
        "project": project,
        "target": "production",
        "files": uploads,
        "meta": {META: digest},
        "projectSettings": {"framework": "vite", "rootDirectory": None},
    }
    deploy = call(
        "criação do deploy",
        "POST",
        "/v13/deployments",
        {"forceNew": 1},
        json.dumps(body).encode(),
        {"Content-Type": "application/json"},
    )
    state = ""
    for _ in range(120):
        state = call("situação", "GET", f"/v13/deployments/{deploy['id']}").get("readyState")
        if state in ("READY", "ERROR", "CANCELED"):
            break
        time.sleep(5)
    print(f"deploy: {state} ({len(files)} arquivos)")
    if state != "READY":
        sys.exit(1)


if __name__ == "__main__":
    main()
