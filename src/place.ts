// Pays choisi, commun à tous les écrans qui en montrent un : tableau et fiche, carte d'Europe,
// dette publique. Chaque écran garde son propre choix si celui-ci ne le concerne pas (la dette
// suit 8 pays, la carte 27).

import { keep, load } from "./dom";

const KEY = "glaux.desk.country";

/** « fr », « gr »… ; « » : zone euro ; null : rien de choisi, chaque écran a son départ. */
export const place = (): string | null => load(KEY);

export const choosePlace = (code: string | undefined): void => keep(KEY, code ?? "");

/** Eurostat écrit « EL » pour la Grèce, « FR » pour la France. */
export const toEurostat = (code: string): string => (code === "gr" ? "EL" : code.toUpperCase());
export const fromEurostat = (code: string): string => (code === "EL" ? "gr" : code.toLowerCase());
