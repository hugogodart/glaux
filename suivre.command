#!/bin/bash
# Glaux — suit la compilation d'une version et relance la partie Mac si GitHub n'avait pas de
# machine libre (arrivé pour les v0.7.0, v0.9.0 et v1.1.0). Lancé par publier.command.
#   cd chemin/vers/Glaux
#   bash suivre.command            (dernière version)
#   bash suivre.command v1.1.0
# Ctrl+C sans risque : la compilation continue sur GitHub. Rien n'est publié : le brouillon attend.

set -uo pipefail
cd "$(dirname "$0")"

VERSION="${1:-v$(node -p 'require("./package.json").version')}"
ESSAIS=20

DEPOT="$(gh repo view --json nameWithOwner --jq .nameWithOwner)" || exit 1

# La compilation apparaît quelques secondes après l'envoi.
COMPILATION=""
for _ in 1 2 3 4 5 6; do
  COMPILATION="$(gh run list --workflow release.yml --branch "$VERSION" --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
  [ -n "$COMPILATION" ] && break
  sleep 10
done
[ -n "$COMPILATION" ] || {
  echo "Pas de compilation trouvée pour $VERSION : https://github.com/$DEPOT/actions"
  exit 1
}

echo "Compilation de $VERSION : https://github.com/$DEPOT/actions/runs/$COMPILATION"
ESSAI=1
while true; do
  # « en cours », puis success ou failure. Réseau coupé : on réessaie.
  ETAT="$(gh run view "$COMPILATION" --json status,conclusion --jq 'if .status == "completed" then .conclusion else "en cours" end' 2>/dev/null)"
  case "$ETAT" in
    "" | "en cours")
      printf "."
      sleep "${PAUSE:-30}"
      ;;
    success)
      echo
      break
      ;;
    *)
      echo
      DETAIL="$(gh run view "$COMPILATION" 2>/dev/null)"
      # Une étape en échec est une vraie erreur, même si la partie Mac attendait aussi une machine.
      RATEES="$(gh run view "$COMPILATION" --json jobs --jq '[.jobs[].steps[]? | select(.conclusion == "failure")] | length' 2>/dev/null)"
      if [ "${RATEES:-0}" != "0" ] || [[ "$DETAIL" != *"not acquired by Runner"* ]]; then
        echo "Échec de la compilation, à corriger : envoie le détail de cette page."
        echo "https://github.com/$DEPOT/actions/runs/$COMPILATION"
        exit 1
      fi
      if [ "$ESSAI" -ge "$ESSAIS" ]; then
        echo "Toujours pas de machine Mac libre après $ESSAIS essais. Recommence plus tard : bash suivre.command $VERSION"
        exit 1
      fi
      ESSAI=$((ESSAI + 1))
      echo "Pas de machine Mac libre chez GitHub : je relance (essai $ESSAI sur $ESSAIS)…"
      gh run rerun "$COMPILATION" --failed || exit 1
      sleep "${PAUSE:-30}"
      ;;
  esac
done

FICHIERS="$(gh release view "$VERSION" --json assets --jq '.assets | length')"
if [ "$FICHIERS" = "6" ]; then
  echo "$VERSION est prête : 6 fichiers, Mac et Windows."
  echo "https://github.com/$DEPOT/releases → ouvre le brouillon → « Publish release »."
else
  echo "Attention : ${FICHIERS:-0} fichier(s) au lieu de 6 dans $VERSION. Ne publie pas et envoie cette page :"
  echo "https://github.com/$DEPOT/releases"
  exit 1
fi
