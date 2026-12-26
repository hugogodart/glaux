// Repères des barres de temps (Remonter le temps, Carte d'Europe) : Lehman, Covid…
// Leurs textes sont dans i18n-desk.ts.

import { svg } from "./dom";
import { td } from "./i18n-desk";
import { monthOf } from "./timeline";

const EVENTS: [string, string][] = [
  ["euro", "2002-01"], ["lehman", "2008-09"], ["greece", "2010-05"], ["draghi", "2012-07"],
  ["negative", "2014-06"], ["covid", "2020-03"], ["ukraine", "2022-02"],
];

/** Demi-largeur du curseur : le premier et le dernier mois tombent sous son centre. */
export const THUMB = 8;

/** Repères, de haut en bas de la barre. `x` : place d'un mois ; `name` : « septembre 2008 ». */
export function eventPins(height: number, x: (month: number) => number, name: (month: number) => string): SVGGElement[] {
  // Fenêtre étroite : un nom qui toucherait le précédent est laissé à l'infobulle.
  let free = 0;
  return EVENTS.map(([id, period]) => {
    const month = monthOf(period);
    const [label, text] = td().timeEvents[id];
    const half = label.length * 3.2;
    const pin = svg("g", { class: "time__pin", "data-month": month, "data-tooltip": `${name(month)} : ${text}` });
    pin.append(
      svg("line", { x1: x(month), x2: x(month), y1: 15, y2: height }),
      svg("text", { x: x(month), y: 11 }, x(month) - half < free ? "" : label),
    );
    free = Math.max(free, x(month) + half + 5);
    return pin;
  });
}
