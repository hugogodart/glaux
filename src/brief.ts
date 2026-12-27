// Calculs de la fiche d'une publication (src/desk-brief.ts) : l'inflation attendue composante par
// composante, et la part de chacune dans la surprise.
//
// Attendu d'une composante : même règle que le total (src-tauri/src/projections.rs). La BCE prévoit
// une moyenne par trimestre ; on en retire les mois publiés, le reste se partage entre les autres.
//
// Part dans la surprise, en points d'inflation (même découpage que inflation.ts) :
//   T(déc. y−1) / T(m, y−1) × p(y) × X(m, y−1) × (publié − attendu) / X(déc. y−1)
// Contrôle (27/12/2026) : sur les 9 mois de 2025-2026 où la BCE détaille les composantes, la somme
// des parts retombe sur la surprise totale à 0,1 point près.

import { PARTS, shift, type Part, type Prices } from "./inflation";
import type { OutlookView, Release } from "./types";

type Edition = OutlookView["editions"][number];

/** En dessous, l'écart peut venir des arrondis. */
export const NOISE = 0.15;

export type PartLine = {
  part: Part;
  /** Inflation du mois d'avant, sur 1 an. */
  before: number | null;
  expected: number | null;
  actual: number | null;
  /** Hausse des prix sur 1 mois, un an plus tôt : au-dessus, l'inflation de la composante monte. */
  hurdle: number | null;
  /** Part dans la surprise, en points d'inflation totale. */
  effect: number | null;
};

const known = (value: number | undefined) => (value === undefined || !Number.isFinite(value) ? null : value);

/** Hausse d'un indice entre deux mois, en %. */
function change(index: Map<string, number>, from: string, to: string): number | null {
  const [a, b] = [index.get(from), index.get(to)];
  return a === undefined || b === undefined ? null : (b / a - 1) * 100;
}

export const yearly = (prices: Prices, part: Part | "total", period: string) =>
  change(prices.index[part], shift(period, -12), period);

/** Hausse des prix du même mois, un an plus tôt. */
export const hurdle = (prices: Prices, part: Part | "total", period: string) =>
  change(prices.index[part], shift(period, -13), shift(period, -12));

function expectedPart(prices: Prices, edition: Edition | undefined, part: Part, period: string): number | null {
  const [year, month] = period.split("-").map(Number);
  const quarter = edition?.quarters.find((q) => q.period === `${year}-Q${Math.floor((month - 1) / 3) + 1}`);
  const mean = quarter?.[part];
  if (mean === undefined || mean === null) return null;
  const before = Array.from({ length: (month - 1) % 3 }, (_, k) => yearly(prices, part, shift(period, -k - 1)));
  if (before.some((v) => v === null)) return null;
  return (3 * mean - before.reduce<number>((a, v) => a + (v ?? 0), 0)) / (3 - before.length);
}

export function partLines(prices: Prices, editions: Edition[], release: Release): PartLine[] {
  const { period } = release;
  const edition = editions.find((e) => e.edition === release.edition);
  const year = Number(period.slice(0, 4));
  const [then, december] = [shift(period, -12), `${year - 1}-12`];
  const total = prices.index.total;
  return PARTS.map((part) => {
    const index = prices.index[part];
    const [expected, actual] = [expectedPart(prices, edition, part, period), yearly(prices, part, period)];
    const share = (prices.weights[part].get(String(year)) ?? NaN) / 1000;
    const scale = ((total.get(december) ?? NaN) / (total.get(then) ?? NaN)) * share * ((index.get(then) ?? NaN) / (index.get(december) ?? NaN));
    return {
      part,
      before: yearly(prices, part, shift(period, -1)),
      expected,
      actual,
      hurdle: hurdle(prices, part, period),
      effect: expected === null || actual === null ? null : known(scale * (actual - expected)),
    };
  });
}

/** Écart moyen entre l'attendu et le publié, et celui de « comme la fois d'avant » ; `except` : période de la fiche. */
export function usualGap(past: Release[], except: string): { gap: number; same: number; count: number } | null {
  const others = past.filter((r) => r.period !== except && r.expected !== null && r.actual !== null && r.previous !== null);
  if (others.length === 0) return null;
  const mean = (gap: (r: Release) => number) => others.reduce((a, r) => a + Math.abs(gap(r)), 0) / others.length;
  return {
    gap: mean((r) => (r.actual ?? 0) - (r.expected ?? 0)),
    same: mean((r) => (r.actual ?? 0) - (r.previous ?? 0)),
    count: others.length,
  };
}
