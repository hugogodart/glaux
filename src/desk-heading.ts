// Titre de la fenêtre : une phrase qui dit l'essentiel de l'écran affiché.

import { $, setText } from "./dom";

/** Écran affiché : une réponse arrivée après un changement d'écran ne change pas le titre. */
let shown = "";

export function showScreen(name: string): void {
  shown = name;
}

export function isShown(name: string): boolean {
  return shown === name;
}

export function setHeading(screen: string, title: string, sub = ""): void {
  if (shown !== screen) return;
  setText("desk-title", title);
  setText("desk-sub", sub);
  $("desk-sub")?.toggleAttribute("hidden", !sub);
}
