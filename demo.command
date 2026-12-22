#!/bin/bash
# Glaux — met à jour la démo web (docs/demo) avec les chiffres du Glaux de ce Mac.
#   cd chemin/vers/Glaux
#   bash demo.command
# Ensuite : bash publier.command, ou git add docs/demo && git commit -m "Démo à jour" && git push

set -euo pipefail
cd "$(dirname "$0")"

DONNEES="$HOME/Library/Application Support/io.github.hugogodart.glaux"
[ -f "$DONNEES/cache.json" ] || {
  echo "Aucune donnée : ouvre Glaux une fois, attends « Mis à jour », puis recommence."
  exit 1
}

echo "1/2 Chiffres du jour (quelques minutes si la BCE est lente)…"
(cd src-tauri && cargo run --quiet -- --demo "$DONNEES" ../docs/demo/donnees.json)
echo "2/2 Page de la démo…"
npx vite build --config vite.demo.config.ts --logLevel warn

echo "Terminé. Pour la voir : npx vite preview --config vite.demo.config.ts --open"
