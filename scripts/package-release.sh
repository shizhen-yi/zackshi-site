#!/bin/sh
# Package the committed website even when invoked from a separate QA directory.
set -eu
repo=$(CDPATH= cd -P "$(dirname "$0")/.." && pwd -P)
commit=$(git -C "$repo" rev-parse --verify 'HEAD^{commit}')
destination=$(mktemp -d "${TMPDIR:-/tmp}/zackshi-release.XXXXXXXX")
archive="$destination/site-$commit.zip"

# Keep build configuration, both locale catalogs, original chapters and assets.
# The archive and any diagnostics live outside the deployable source tree.
if ! git -C "$repo" archive --format=zip --output="$archive" "$commit" -- \
  .vercelignore app components i18n messages public world \
  next.config.ts postcss.config.mjs proxy.ts tsconfig.json vercel.json \
  package.json package-lock.json; then
  rm -f "$archive"
  rmdir "$destination"
  exit 1
fi
printf '%s\n' "$archive"
