#!/usr/bin/env bash
# Copies the self-hosted brand fonts from the RDH website repo.
# Supreme (ITF Free Font License) is not committed here because this repository is public
# and the licence does not permit redistributing the font files. Bebas Neue (SIL OFL) is committed.
set -euo pipefail
SRC="${1:-../rdhcoaching/fonts}"
mkdir -p public/fonts
cp "$SRC"/supreme-*.woff2 public/fonts/
echo "Copied Supreme from $SRC"
