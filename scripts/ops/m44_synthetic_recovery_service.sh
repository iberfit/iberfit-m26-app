#!/usr/bin/env bash
# Disposable M44 PG17 cluster. No external network, host ports or hosted secrets.
# Source to connect; execute start/stop for lifecycle. Never log credentials.
m44_fixture_fail(){ echo "M44_SYNTHETIC_RECOVERY_SERVICE_$1" >&2; return 60; }
m44_fixture_identity(){
  [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux &&
     "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]] ||
    { m44_fixture_fail RUNNER_REQUIRED; return 60; }
  M44_FIXTURE_NAME="iberfit-m44-recovery-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
  M44_FIXTURE_LABEL="${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
}
m44_fixture_verify(){
  m44_fixture_identity || return 60
  local id image network label ports
  id=$(docker inspect --format '{{.Id}}' "$M44_FIXTURE_NAME") || return 60
  [[ "$id" =~ ^[a-f0-9]{64}$ ]] || { m44_fixture_fail INVALID_ID; return 60; }
  image=$(docker inspect --format '{{.Config.Image}}' "$id") || return 60
  network=$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$id") || return 60
  label=$(docker inspect --format '{{index .Config.Labels "iberfit.m44.synthetic-run"}}' "$id") || return 60
  ports=$(docker port "$id") || return 60
  [[ "$image" == supabase/postgres:17.6.1.147 && "$network" == none &&
     "$label" == "$M44_FIXTURE_LABEL" && -z "$ports" ]] ||
    { m44_fixture_fail ISOLATION_REQUIRED; return 60; }
  M44_SYNTHETIC_CONTAINER=$id
}
m44_fixture_connect(){
  m44_fixture_verify || return 60
  [[ "$(docker inspect --format '{{.State.Running}}' "$M44_SYNTHETIC_CONTAINER")" == true ]] ||
    { m44_fixture_fail NOT_RUNNING; return 60; }
  local credential
  credential=$(docker exec "$M44_SYNTHETIC_CONTAINER" printenv POSTGRES_PASSWORD) || return 60
  [[ "$credential" =~ ^[a-f0-9]{64}$ ]] ||
    { m44_fixture_fail CREDENTIAL_INVALID; return 60; }
  # Mask before any subsequent command can print the synthetic credential.
  echo "::add-mask::$credential"
  export PGPASSWORD=$credential
  export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=supabase_admin
  export M44_SYNTHETIC_CONTAINER
}
m44_fixture_start(){
  m44_fixture_identity || return 60
  local credential ready=false image_ready=false
  if docker image inspect supabase/postgres:17.6.1.147 >/dev/null 2>&1; then
    image_ready=true
  else
    for attempt in 1 2 3; do
      if docker pull supabase/postgres:17.6.1.147 >/dev/null 2>&1; then
        image_ready=true; break
      fi
      if [[ "$attempt" -lt 3 ]]; then sleep "$((attempt * 5))"; fi
    done
  fi
  [[ "$image_ready" == true ]] || { m44_fixture_fail IMAGE_UNAVAILABLE; return 60; }
  credential=$(openssl rand -hex 32) || return 60
  [[ "$credential" =~ ^[a-f0-9]{64}$ ]] || return 60
  echo "::add-mask::$credential"
  # Pass by environment name, never place the credential in Docker arguments.
  POSTGRES_PASSWORD=$credential docker run --detach --name "$M44_FIXTURE_NAME" \
    --label "iberfit.m44.synthetic-run=$M44_FIXTURE_LABEL" --network none \
    -e POSTGRES_USER=supabase_admin -e POSTGRES_DB=postgres -e POSTGRES_PASSWORD \
    supabase/postgres:17.6.1.147 >/dev/null || return 60
  m44_fixture_connect || return 60
  for attempt in $(seq 1 90); do
    if docker exec -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER "$M44_SYNTHETIC_CONTAINER" \
      psql -X -qAt -v ON_ERROR_STOP=1 -d postgres -c 'SELECT 1' 2>/dev/null | grep -qx 1; then
      ready=true; break
    fi
    sleep 2
  done
  [[ "$ready" == true ]] || { m44_fixture_fail NOT_READY; return 60; }
  docker exec "$M44_SYNTHETIC_CONTAINER" sh -c 'test -f "$(pg_config --sharedir)/extension/supabase_vault.control"' || return 60
  echo 'IBERFIT_M44_SYNTHETIC_NETWORK_NONE_NO_PORTS_AND_VAULT_VERIFIED'
}
m44_fixture_stop(){
  m44_fixture_identity || return 60
  # Missing container means nothing to clean. An existing foreign container
  # MUST NOT be touched; exact identity/label verification is mandatory.
  if ! docker inspect "$M44_FIXTURE_NAME" >/dev/null 2>&1; then
    local matches
    matches=$(docker container ls -a --filter "name=^/${M44_FIXTURE_NAME}$" --format '{{.ID}}') || return 60
    [[ -z "$matches" ]] || { m44_fixture_fail CLEANUP_IDENTITY_UNAVAILABLE; return 60; }
    return 0
  fi
  m44_fixture_verify || return 60
  docker rm -f "$M44_SYNTHETIC_CONTAINER" >/dev/null || return 60
  echo 'IBERFIT_M44_SYNTHETIC_NETWORKLESS_CONTAINER_REMOVED'
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail
  case "${1:-}" in
    start) m44_fixture_start;;
    stop) m44_fixture_stop;;
    *) m44_fixture_fail USAGE; exit 60;;
  esac
fi
