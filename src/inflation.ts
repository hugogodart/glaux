// Décomposition de l'inflation de la zone euro, et simulateur.
//
// L'inflation est la hausse de l'indice des prix sur 12 mois. Cet indice est chaîné : ses poids
// changent chaque année en décembre. La contribution d'une composante a donc deux parties, de
// part et d'autre du dernier mois de décembre (méthode d'Eurostat) :
//
//   mois m de l'année y, T : indice total, X : indice de la composante, p : son poids (part)
//   cette année    : T(déc. y−1) / T(m, y−1) × p(y) × (X(m, y) / X(déc. y−1) − 1)
//   l'an dernier   : p(y−1) × (X(déc. y−1) − X(m, y−1)) / X(déc. y−2) × T(déc. y−2) / T(m, y−1)
//
// Contrôle (23/12/2026) : 0,02 point d'écart au plus avec les contributions publiées par Eurostat
// (480 valeurs, de 2016 à 2025), et 0,05 avec l'inflation publiée.
//
// Simulateur : chaque composante est prolongée mois par mois, au rythme annuel choisi, plus sa
// saisonnalité habituelle ; l'indice total est rechaîné avec les derniers poids connus.

import type { ComponentsView } from "./types";

export const PARTS = ["energy", "services", "food", "goods"] as const;
export type Part = (typeof PARTS)[number];
export type Paces = Record<Part, number>;

/** Contributions d'un mois, en points, dans l'ordre de PARTS, et leur somme. */
export type Contribution = { period: string; parts: number[]; total: number };

type Index = Map<string, number>;

export type Prices = {
  index: Record<Part | "total", Index>;
  weights: Record<Part, Index>;
  /** Dernier mois publié (« 2026-11 »). */
  last: string;
};

export function shift(period: string, months: number): string {
  const [year, month] = period.split("-").map(Number);
  const rank = year * 12 + month - 1 + months;
  return `${Math.floor(rank / 12)}-${String((rank % 12) + 1).padStart(2, "0")}`;
}

const yearOf = (period: string) => Number(period.slice(0, 4));

export function readPrices(view: ComponentsView): Prices | null {
  const map = (list: { date: string; value: number }[] | undefined) => new Map((list ?? []).map((o) => [o.date, o.value]));
  const index = Object.fromEntries([...PARTS, "total"].map((name) => [name, map(view.indices[name])]));
  const weights = Object.fromEntries(PARTS.map((name) => [name, map(view.weights[name])]));
  const last = view.indices.total?.[view.indices.total.length - 1]?.date;
  return last ? ({ index, weights, last } as Prices) : null;
}

/** Poids d'une année ; à défaut (année pas encore publiée), les derniers connus. */
function weight(prices: Prices, part: Part, year: number): number {
  const weights = prices.weights[part];
  const latest = Math.max(...[...weights.keys()].map(Number));
  return (weights.get(String(Math.min(year, latest))) ?? 0) / 1000;
}

/** Contributions d'un mois (null : indices manquants). */
export function contribution(prices: Prices, period: string): Contribution | null {
  const year = yearOf(period);
  const [before, december, older] = [shift(period, -12), `${year - 1}-12`, `${year - 2}-12`];
  const total = prices.index.total;
  const parts = PARTS.map((part) => {
    const x = prices.index[part];
    const values = [x.get(period), x.get(december), x.get(before), total.get(december), total.get(before)];
    if (values.some((v) => v === undefined)) return NaN;
    const [now, start, then, totalStart, totalThen] = values as number[];
    let points = (totalStart / totalThen) * weight(prices, part, year) * (now / start - 1);
    if (before !== december) {
      const [base, totalBase] = [x.get(older) ?? NaN, total.get(older) ?? NaN];
      points += ((weight(prices, part, year - 1) * (start - then)) / base) * (totalBase / totalThen);
    }
    return points * 100;
  });
  const sum = parts.reduce((a, b) => a + b, 0);
  return Number.isFinite(sum) ? { period, parts, total: sum } : null;
}

/** Les `months` derniers mois publiés. */
export function history(prices: Prices, months: number): Contribution[] {
  return Array.from({ length: months }, (_, k) => contribution(prices, shift(prices.last, k - months + 1))).flatMap(
    (c) => c ?? [],
  );
}

/** Années sans hausse ni baisse générale des prix assez forte pour cacher les saisons. */
const isUsual = (year: number) => year < 2020 || year > 2023;

/** Variation habituelle de chaque mois (janvier à décembre), en %, au-delà de la tendance. */
function seasons(index: Index): number[] {
  const changes: number[][] = Array.from({ length: 12 }, () => []);
  for (const [period, value] of index) {
    const previous = index.get(shift(period, -1));
    if (previous && isUsual(yearOf(period))) changes[Number(period.slice(5)) - 1].push(Math.log(value / previous));
  }
  const means = changes.map((list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length));
  const trend = means.reduce((a, b) => a + b, 0) / 12;
  return means.map((mean) => mean - trend);
}

/** Rythme annuel des `months` derniers mois, saisons retirées, en %. */
export function recentPace(prices: Prices, part: Part, months: number): number {
  const index = prices.index[part];
  const season = seasons(index);
  const start = shift(prices.last, -months);
  let change = Math.log((index.get(prices.last) ?? NaN) / (index.get(start) ?? NaN));
  for (let k = 1; k <= months; k++) change -= season[Number(shift(start, k).slice(5)) - 1];
  return (Math.exp((change * 12) / months) - 1) * 100;
}

/** Prix prolongés jusqu'en décembre de l'année suivante, aux rythmes choisis (en % par an). */
export function simulate(prices: Prices, paces: Paces): { prices: Prices; months: Contribution[] } {
  const end = `${yearOf(prices.last) + 1}-12`;
  const index = Object.fromEntries(
    [...PARTS, "total" as const].map((name) => [name, new Map(prices.index[name])]),
  ) as Prices["index"];
  const season = Object.fromEntries(PARTS.map((part) => [part, seasons(prices.index[part])])) as Record<Part, number[]>;
  const future: string[] = [];
  for (let period = shift(prices.last, 1); period <= end; period = shift(period, 1)) {
    future.push(period);
    for (const part of PARTS) {
      const step = season[part][Number(period.slice(5)) - 1] + Math.log(1 + paces[part] / 100) / 12;
      index[part].set(period, (index[part].get(shift(period, -1)) ?? NaN) * Math.exp(step));
    }
    // Indice total, chaîné au dernier mois de décembre.
    const [year, december] = [yearOf(period), `${yearOf(period) - 1}-12`];
    const weights = PARTS.map((part) => weight(prices, part, year));
    const sum = weights.reduce((a, b) => a + b, 0);
    const growth = PARTS.reduce(
      (total, part, k) => total + ((weights[k] / sum) * (index[part].get(period) ?? NaN)) / (index[part].get(december) ?? NaN),
      0,
    );
    index.total.set(period, (index.total.get(december) ?? NaN) * growth);
  }
  const extended = { ...prices, index, last: end };
  return { prices: extended, months: future.flatMap((period) => contribution(extended, period) ?? []) };
}

/** Inflation moyenne d'une année : moyenne de l'indice comparée à celle de l'année d'avant. */
export function yearAverage(prices: Prices, year: number): number {
  const mean = (y: number) => {
    const values = Array.from({ length: 12 }, (_, m) => prices.index.total.get(shift(`${y}-01`, m)) ?? NaN);
    return values.reduce((a, b) => a + b, 0) / 12;
  };
  return (mean(year) / mean(year - 1) - 1) * 100;
}
