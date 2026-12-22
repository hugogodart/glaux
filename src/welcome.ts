// Écran d'accueil du premier lancement : où vit Glaux, raccourci global, icônes de l'en-tête,
// démarrage automatique et alertes (cases cochées), « C'est parti » (commande finish_welcome).
//
// Rust ouvre le panneau de lui-même au premier lancement (main.rs, setup) et envoie
// `welcome: true` tant que l'accueil n'a pas été validé. Les données de la BCE se téléchargent
// pendant la lecture : la liste est prête quand l'utilisateur clique.

import { invoke } from "@tauri-apps/api/core";

import { IS_MAC } from "./format";
import { t } from "./i18n";
import type { DashboardView } from "./types";

/** Raccourci global qui ouvre le panneau (main.rs : `panel_shortcut`). */
export const SHORTCUT_LABEL = IS_MAC ? "⌃⌥G" : "Ctrl+Alt+G";

/** Accueil validé : l'écran se ferme tout de suite, sans attendre la réponse de Rust. */
let done = false;

const $ = (id: string) => document.getElementById(id);

/** Vrai tant que l'accueil est à afficher. */
export function welcomeVisible(view: DashboardView | null): boolean {
  return !!view?.welcome && !done;
}

/** Icône d'un bouton de l'en-tête, recopiée pour la légende (même dessin, sans le bouton). */
function headerIcon(buttonId: string): Node {
  const button = $(buttonId);
  const svg = button?.querySelector("svg:not(.icon-shrink)");
  if (svg) return svg.cloneNode(true);
  // Bouton texte (↻) : dans un span, pour garder l'espace avec la légende (flex).
  const glyph = document.createElement("span");
  glyph.className = "welcome__glyph";
  glyph.textContent = button?.textContent?.trim() ?? "";
  return glyph;
}

/** Textes, légende des icônes et état du téléchargement (les cases gardent leur choix). */
export function renderWelcome(view: DashboardView): void {
  const strings = t();
  const set = (id: string, text: string) => {
    const node = $(id);
    if (node) node.textContent = text;
  };
  set("welcome-title", strings.welcomeTitle);
  set("welcome-lead", strings.welcomeLead);
  set("welcome-autostart-label", strings.welcomeAutostart);
  set("welcome-alerts-label", strings.welcomeAlerts);
  const start = $("welcome-start") as HTMLButtonElement | null;
  if (start && !start.disabled) start.textContent = strings.welcomeStart;

  const points = $("welcome-points");
  if (points) {
    const item = (...children: (Node | string)[]) => {
      const li = document.createElement("li");
      li.append(...children);
      return li;
    };
    const shortcut = document.createElement("kbd");
    shortcut.textContent = SHORTCUT_LABEL;
    const [before, after] = strings.welcomeShortcut("\u0000").split("\u0000");

    // Légende des icônes de l'en-tête, dans leur ordre d'affichage.
    const legend = document.createElement("span");
    legend.className = "welcome__icons";
    const icons: [string, string][] = [
      ["customize-open", strings.welcomeIconCustomize],
      ["note-open", strings.welcomeIconNote],
      ["excel", strings.welcomeIconExcel],
      ["desk-open", strings.welcomeIconDesk],
      ["refresh", strings.welcomeIconRefresh],
      ["large-toggle", strings.welcomeIconLarge],
    ];
    for (const [id, label] of icons) {
      const entry = document.createElement("span");
      entry.className = "welcome__icon";
      entry.append(headerIcon(id), label);
      legend.append(entry);
    }

    points.replaceChildren(
      item(IS_MAC ? strings.welcomeWhereMac : strings.welcomeWhereWindows),
      item(before, shortcut, after),
      item(strings.welcomeDetail),
      item(strings.welcomeIcons, legend),
    );
  }

  // Téléchargement en cours pendant la lecture : on dit où il en est.
  const hasData = view.indicators.some((i) => i.latest);
  const status = $("welcome-status");
  if (status) {
    status.textContent = hasData
      ? strings.welcomeReady
      : view.error && !view.refreshing
        ? strings.welcomeFailed
        : strings.welcomeLoading;
    status.classList.toggle("is-ready", hasData);
  }
}

/** « C'est parti » : enregistre les choix (Rust) et ferme l'accueil (`onDone`). */
export function setupWelcome(onDone: () => void): void {
  const start = $("welcome-start") as HTMLButtonElement | null;
  start?.addEventListener("click", () => {
    const autostart = ($("welcome-autostart") as HTMLInputElement | null)?.checked ?? true;
    const alerts = ($("welcome-alerts") as HTMLInputElement | null)?.checked ?? true;
    start.disabled = true;
    done = true;
    onDone();
    invoke("finish_welcome", { autostart, alerts }).catch((err) => {
      // Choix non enregistré : l'accueil reviendra au prochain lancement.
      console.error("Accueil non enregistré :", err);
    });
  });
}
