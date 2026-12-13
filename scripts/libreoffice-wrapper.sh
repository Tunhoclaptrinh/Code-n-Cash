#!/usr/bin/env bash
set -euo pipefail

# Keep the API's temporary paths identical inside the local converter container.
# No project files or database volumes need to be mounted.
preview_tmp="${TMPDIR:-/tmp}"
exec docker run --rm --pull=never --network=none \
  --user "$(id -u):$(id -g)" \
  --env HOME=/tmp \
  --volume "${preview_tmp}:${preview_tmp}" \
  local/libreoffice "$@"
