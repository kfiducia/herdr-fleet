#!/bin/sh
# Installs Fleet from this checkout, carrying a Kanso install's state over (see install.mjs).
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
exec node "$ROOT/scripts/install.mjs" "$@"
