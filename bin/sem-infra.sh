#!/usr/bin/env bash
# Falha se o repo (público) tiver pista de infra real. Placeholders passam.
set -u
cd "$(dirname "$0")/.."
pat="duck""dns|ark-""flix|201\.23\.|sol""omon|noah""_dev|media""-stack|vercel\.app|\bVPS\b"
hits=$(git grep -nIiE "$pat" -- . ':!bin/sem-infra.sh' |
  command grep -viE "(meu|exemplo|seu)[a-z0-9-]*\.duck""dns\.org" || true)
if [ -n "$hits" ]; then
  echo "pista de infra no repo público:" >&2
  echo "$hits" >&2
  exit 1
fi
echo "sem pista de infra"
