#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v docker >/dev/null 2>&1 && [ -x "$HOME/.docker/bin/docker" ]; then
  PATH="$HOME/.docker/bin:$PATH"
  export PATH
fi
if ! docker info >/dev/null 2>&1; then
  echo 'Docker Desktop недоступен. Откройте его и дождитесь запуска Docker Engine.' >&2
  exit 1
fi
if [ ! -f .env.finatic-local ]; then
  umask 077
  {
    printf 'LOCAL_DB_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    printf 'LOCAL_AUTH_SECRET=%s\n' "$(openssl rand -hex 32)"
    printf 'LOCAL_NEXTAUTH_SECRET=%s\n' "$(openssl rand -hex 32)"
  } > .env.finatic-local
fi
docker compose --env-file .env.finatic-local -f docker-compose.local.yml up --build -d --wait
printf '\nФинатик: http://localhost:3000\nAPI: http://localhost:8000/docs\n'
