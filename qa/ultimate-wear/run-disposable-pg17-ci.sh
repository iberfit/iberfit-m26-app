#!/usr/bin/env bash
# Synthetic, isolated, CI only. No secrets, hosted project or external DB accepted.
set -Eeuo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux ]] || exit 65
[[ $# == 1 ]] || exit 65
cd "$(dirname "$0")"
case "$1" in
    capture) script=final-release/broker/run-pg17.sh ;;
    guided) script=final-release/run-pg17.sh ;;
    capture-lifecycle) script=run-capture-sql-lifecycle-pg17.sh ;;
    capture-production) script=run-capture-sql-production-pg17.sh ;;
    *) exit 65 ;;
esac
unset PGSERVICE PGSERVICEFILE PGOPTIONS PGHOSTADDR
credential="$(openssl rand -hex 32)"
[[ "$credential" =~ ^[a-f0-9]{64}$ ]] || exit 65
printf '::add-mask::%s\n' "$credential"
export POSTGRES_PASSWORD=$credential PGPASSWORD=$credential
unset credential
export IBERFIT_PG17_SYNTHETIC_ONLY=YES PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGDATABASE=postgres
container_id="$(docker run -d --rm -e POSTGRES_PASSWORD -p 127.0.0.1:5432:5432 postgres:17-alpine)"
trap 'docker rm -f "$container_id" >/dev/null 2>&1 || true' EXIT
unset POSTGRES_PASSWORD
for ((attempt=0;attempt<60;attempt++)); do
    if docker exec -e PGPASSWORD "$container_id" psql -h 127.0.0.1 -U postgres -d postgres -Atqc 'SELECT 1' >/dev/null 2>&1; then
        bash "$script"
        exit 0
    fi
    sleep 1
done
echo 'IBERFIT_WEAR_DISPOSABLE_PG17_NOT_READY' >&2
exit 65
