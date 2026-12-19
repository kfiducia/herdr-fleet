#!/bin/sh
# Installs the newest stable Fleet release without a clone:
#   curl -fsSL https://raw.githubusercontent.com/kfiducia/herdr-fleet/main/scripts/get.sh | sh
# Extra options go to the installer: ... | sh -s -- --dry-run   (FLEET_VERSION=5.0.0 picks a release).
# The download is checked against fleet's release key, the same one the updater trusts
# (fleet/mods/fleet-tabs/allowed_signers; tests/get.test.mjs keeps the two equal), before anything runs.
set -eu

REPO=kfiducia/herdr-fleet
KEY='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILAkzmKLHTCngFkYBXINN5F9jJ+hPm2tvZX3ZgCTssvz'

fail() { echo "fleet: $1" >&2; exit 1; }

main() {
  for tool in curl tar ssh-keygen node; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is needed and was not found"
  done

  version=${FLEET_VERSION:-}
  if [ -z "$version" ]; then
    # /releases/latest redirects to the newest stable tag; prereleases never answer it.
    url=$(curl -fsSL --proto '=https' --proto-redir '=https' --max-time 30 -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest") \
      || fail "could not find the newest release"
    version=${url##*/v}
  fi
  case $version in
    *[!0-9A-Za-z.-]* | "") fail "not a release version: $version" ;;
  esac

  stage=$(mktemp -d "${TMPDIR:-/tmp}/fleet-get.XXXXXX")
  # The real path: on macOS $TMPDIR is behind a symlink, and a script run through it does not see itself as main.
  stage=$(cd "$stage" && pwd -P)
  trap 'rm -rf "$stage"' EXIT
  trap 'exit 130' INT TERM
  base="https://github.com/$REPO/releases/download/v$version/fleet-v$version.tar.gz"

  echo "fleet: downloading $version"
  curl -fsSL --proto '=https' --proto-redir '=https' --max-time 120 -o "$stage/release.tar.gz" "$base" \
    || fail "the download failed (is v$version a release?)"
  curl -fsSL --proto '=https' --proto-redir '=https' --max-time 60 -o "$stage/release.tar.gz.sig" "$base.sig" \
    || fail "the release's signature could not be downloaded"

  printf 'fleet-release namespaces="fleet-release" %s\n' "$KEY" > "$stage/allowed_signers"
  ssh-keygen -Y verify -f "$stage/allowed_signers" -I fleet-release -n fleet-release \
    -s "$stage/release.tar.gz.sig" < "$stage/release.tar.gz" >/dev/null 2>&1 \
    || fail "the download is not signed with fleet's key, so nothing was installed"

  mkdir "$stage/src"
  tar -xzf "$stage/release.tar.gz" -C "$stage/src" --strip-components=1 || fail "the download could not be opened"
  got=$(sed -n 's/.*"version"[^"]*"\([^"]*\)".*/\1/p' "$stage/src/fleet/mods/fleet-chrome/version.json")
  [ "$got" = "$version" ] || fail "the v$version download says it is ${got:-no version}, so nothing was installed"
  echo "fleet: signature checked, installing"
  node "$stage/src/scripts/install.mjs" "$@"
}

# Nothing runs until the whole script has arrived.
main "$@"
