#!/bin/bash
# Glaux — publier une nouvelle version (une fois premiere-mise-en-ligne.command passé).
#   cd chemin/vers/Glaux
#   bash publier.command
#
#  1. enregistre les changements du dossier (commit) ;
#  2. passe au numéro de version suivant ;
#  3. envoie tout sur GitHub, qui teste, compile Mac + Windows et prépare un brouillon de version.
# Les utilisateurs ne voient la mise à jour qu'une fois le brouillon publié (« Publish release »).

set -euo pipefail
cd "$(dirname "$0")"

command -v gh >/dev/null || {
  echo "Lance d'abord : bash premiere-mise-en-ligne.command"
  exit 1
}

ACTUELLE="$(node -p 'require("./package.json").version')"
echo "Version actuelle : $ACTUELLE"
echo "  1) correctif   (ex. 0.1.0 → 0.1.1)"
echo "  2) nouveautés  (ex. 0.1.0 → 0.2.0)"
echo "  3) version majeure (ex. 0.10.0 → 1.0.0)"

# Rien n'a changé depuis la dernière version : sans doute un deuxième lancement par erreur.
if [ -z "$(git status --porcelain)" ] && git diff --quiet "v$ACTUELLE" HEAD 2>/dev/null; then
  read -r -p "Rien n'a changé depuis la version $ACTUELLE. Publier quand même ? [o/N] : " SUR
  case "$SUR" in
    o | O | oui) ;;
    *)
      echo "Rien n'est publié."
      exit 0
      ;;
  esac
fi

read -r -p "Type de version [1/2/3] : " TYPE
case "$TYPE" in
  1) NIVEAU="patch" ;;
  2) NIVEAU="minor" ;;
  3) NIVEAU="major" ;;
  *)
    echo "Réponse attendue : 1, 2 ou 3. Rien n'est publié."
    exit 1
    ;;
esac

read -r -p "Ce qui change, en une ligne : " MESSAGE
[ -n "$MESSAGE" ] || {
  echo "Message vide : rien n'est publié."
  exit 1
}

# Démo web (docs/demo) : le site y renvoie, elle doit exister ; ses chiffres datent de l'export.
read -r -p "Mettre la démo web à jour avec les chiffres du jour ? [O/n] : " DEMO
case "$DEMO" in
  n | N | non) ;;
  *) bash demo.command || echo "Démo non mise à jour." ;;
esac
[ -f docs/demo/donnees.json ] && [ -f docs/demo/index.html ] || {
  echo "Pas de démo dans docs/demo : lance d'abord « bash demo.command ». Rien n'est publié."
  exit 1
}

# Même réglage que la version finale : une erreur invisible pendant les essais (npm run tauri dev)
# s'arrête ici, avant l'envoi.
echo "Vérification de la version finale (1 à 3 min la première fois)…"
{ npm run build >/dev/null && cargo check --quiet --release --manifest-path src-tauri/Cargo.toml; } || {
  echo "La version finale ne se compile pas : envoie ce message. Rien n'est publié."
  exit 1
}

git add -A
git diff --cached --quiet || git commit -q -m "$MESSAGE"
# Nouveau numéro dans package.json + commit + étiquette vX.Y.Z (lue par GitHub Actions).
npm version "$NIVEAU" -m "Glaux %s : $MESSAGE"
git push --follow-tags

echo
echo "Glaux $(node -p 'require("./package.json").version') envoyée."
echo "Compilation (environ 15 min). Tu peux laisser cette fenêtre ouverte : elle relance si besoin et dit quand c'est prêt."
bash suivre.command
