#!/usr/bin/env bash
# Preparação privada e validação. Não aplica Compose nem altera ficheiros ativos.
set -euo pipefail
umask 077
trap 'echo "Preparacao interrompida; nenhuma configuracao ativa foi promovida." >&2' ERR

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SOURCE_ROOT="$(cd -- "$SCRIPT_DIR/../.." && pwd -P)"
ROOT_DIR="$(pwd -P)"
PILOTO_DIR="${UNIDAL_PILOTO_DIR:-$HOME/backups/unidal/piloto-facial-20261230-105822}"

command -v cygpath >/dev/null
[ -f "$ROOT_DIR/docker-compose.yml" ]
[ -f "$PILOTO_DIR/publicacao-diarias-jwt.json" ]
if [ -n "${COMPOSE_FILE:-}" ] || [ -n "${UNIDAL_COMPOSE_SOURCE:-}" ]; then
  echo "Ha seletores Compose exportados no processo. Verificar antes de preparar o .env local." >&2
  exit 1
fi

UNIFICACAO_DIR="$PILOTO_DIR/unificacao-$(date +%Y%m%d-%H%M%S)"
mkdir "$UNIFICACAO_DIR"
UNIFICACAO_WIN="$(cygpath -m "$UNIFICACAO_DIR")"
ROOT_WIN="$(cygpath -m "$ROOT_DIR")"
PILOTO_WIN="$(cygpath -m "$PILOTO_DIR")"
PYTHON_IMAGE="$(docker inspect --format '{{.Image}}' unidal_api)"

cp "$ROOT_DIR/docker-compose.yml" "$UNIFICACAO_DIR/docker-compose-antes.yml"
if [ -f "$ROOT_DIR/.env" ]; then
  cp "$ROOT_DIR/.env" "$UNIFICACAO_DIR/env-antes"
fi
cp "$PILOTO_DIR/publicacao-diarias-jwt.json" "$UNIFICACAO_DIR/ativo-antes.json"
docker inspect unidal_api unidal_frontend unidal_db npm cloudflared duckdns \
  > "$UNIFICACAO_DIR/runtime.json"
docker compose -p unidal -f "$ROOT_DIR/docker-compose.yml" config --format json \
  > "$UNIFICACAO_DIR/base.json"

MSYS_NO_PATHCONV=1 docker run --rm -i --network none \
  --mount "type=bind,source=$UNIFICACAO_WIN,target=/state" \
  --mount "type=bind,source=$ROOT_WIN,target=/project,readonly" \
  --entrypoint python "$PYTHON_IMAGE" - \
  --base /state/base.json --active /state/ativo-antes.json \
  --runtime /state/runtime.json --destination /state/compose-unificado.json \
  --root-env /project/.env --env-destination /state/env-unificado \
  --active-path "$PILOTO_WIN/publicacao-diarias-jwt.json" \
  < "$SCRIPT_DIR/unify_production_compose.py"

docker compose -p unidal -f "$UNIFICACAO_WIN/compose-unificado.json" config --format json \
  > "$UNIFICACAO_DIR/explicit-check.json"
UNIDAL_COMPOSE_SOURCE="$UNIFICACAO_WIN/compose-unificado.json" docker compose -p unidal \
  --env-file "$UNIFICACAO_WIN/env-unificado" -f "$SOURCE_ROOT/docker-compose.yml" config --format json \
  > "$UNIFICACAO_DIR/entrypoint-check.json"

MSYS_NO_PATHCONV=1 docker run --rm --network none \
  --mount "type=bind,source=$UNIFICACAO_WIN,target=/state,readonly" \
  --entrypoint python "$PYTHON_IMAGE" -c '
import json
from pathlib import Path
p = Path("/state")
a = json.loads((p/"explicit-check.json").read_text(encoding="utf-8-sig"))
b = json.loads((p/"entrypoint-check.json").read_text(encoding="utf-8-sig"))
assert a == b, "A entrada nova e o Compose explicito nao resolvem a mesma configuracao; parar."
runtime = json.loads((p/"runtime.json").read_text(encoding="utf-8-sig"))
for container in runtime:
    name = container["Config"]["Labels"]["com.docker.compose.service"]
    if name == "frontend":
        continue
    expected = dict(item.split("=", 1) for item in container["Config"].get("Env") or [])
    resolved = a["services"][name].get("environment") or {}
    for key, value in resolved.items():
        assert expected.get(key) == value, "Ambiente resolvido divergente no servico " + name + ": " + key
print("UNIFICACAO VALIDADA — entrada unica e configuracao privada coincidem")
'

for filename in compose.yaml compose.yml docker-compose.yaml compose.override.yaml compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do
  if [ -f "$ROOT_DIR/$filename" ]; then
    printf 'Rever ficheiro adicional antes da promocao: %s\n' "$filename"
  fi
done
printf 'Candidatos e backups guardados em: %s\n' "$UNIFICACAO_DIR"
echo "Nenhum servico foi reiniciado. Nao partilhe os JSON nem o .env privados."
