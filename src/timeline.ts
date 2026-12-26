// Machine à remonter le temps : calculs seulement (l'écran est dans desk-time.ts).
//
// 1. « Quand a-t-on déjà vu ça ? » Chaque mois est décrit par 10 mesures de la zone euro. L'écart
//    entre deux mois est la moyenne quadratique des 10 différences, chacune rapportée à la
//    dispersion habituelle de la mesure (la moitié de l'écart entre ses 16e et 84e centiles, moins
//    sensible au Covid qu'un écart type) et limitée à 3 pour qu'une seule mesure ne décide pas.
//    Seuls comptent les mois d'avant, à 18 mois au moins : sinon on retrouverait le mois dernier.
// 2. « Prévu et réel » : prévisions de la BCE, édition par édition depuis décembre 2000
//    (past-projections.json, base MPD de la BCE, complétée par Rust pour les éditions suivantes).

import past from "./past-projections.json";
import type { Observation } from "./types";

// ---------- Mois ----------

/** Rang d'un mois : « 2026-11 » → 2026 × 12 + 10. Un trimestre : son premier mois. */
export function monthOf(period: string): number {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(period);
  if (quarter) return Number(quarter[1]) * 12 + (Number(quarter[2]) - 1) * 3;
  return Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;
}

export function periodOf(month: number): string {
  return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;
}

/** Une valeur par mois. Un taux directeur vaut jusqu'au suivant ; un trimestre, trois mois. */
export type Monthly = Map<number, number>;

export function monthly(points: Observation[], kind: "month" | "quarter" | "rate" = "month"): Monthly {
  const values: Monthly = new Map();
  points.forEach(({ date, value }, i) => {
    const from = monthOf(date);
    const next = kind === "rate" ? monthOf(points[i + 1]?.date ?? date) : from + (kind === "quarter" ? 2 : 0);
    for (let month = from; month <= Math.max(from, next); month++) values.set(month, value);
  });
  return values;
}

// ---------- Épisodes proches ----------

export type Series = Record<"hicp" | "core" | "energy" | "esi" | "unemployment" | "industry" | "deposit" | "yield", Monthly>;

/** Mesures comparées, dans l'ordre du tableau. */
export const MEASURES = [
  "hicp", "core", "energy", "deposit", "deposit_change", "slope", "unemployment", "unemployment_change", "esi", "industry",
] as const;
export type Measure = (typeof MEASURES)[number];

/** Premier mois où les 10 mesures existent. */
export const FIRST = monthOf("2001-01");
const APART = 18;
const BETWEEN = 12;
/** Mois passés comparables au minimum : de quoi trouver 3 épisodes, à partir d'août 2005. */
const ENOUGH = 38;
/** Avant, la comparaison se fait avec les mois qui ont suivi ; ils ont alors 2 ans de suite connus. */
const FOLLOWED_BY = 24;
const CLIP = 3;
/** Un chiffre pas encore publié : le dernier connu, s'il a 3 mois au plus. */
const LATE = 3;

/** Au-delà, l'épisode le plus proche ne ressemble pas vraiment : on le dit. */
export const CLOSE = 1;
export const FAR = 1.4;

function known(values: Monthly, month: number): number | undefined {
  for (let back = 0; back <= LATE; back++) {
    const value = values.get(month - back);
    if (value !== undefined) return value;
  }
  return undefined;
}

export function measure(series: Series, id: Measure, month: number): number | undefined {
  const change = (values: Monthly) => {
    const [now, before] = [known(values, month), known(values, month - 12)];
    return now === undefined || before === undefined ? undefined : now - before;
  };
  if (id === "deposit_change") return change(series.deposit);
  if (id === "unemployment_change") return change(series.unemployment);
  if (id === "slope") {
    const [long, short] = [known(series.yield, month), known(series.deposit, month)];
    return long === undefined || short === undefined ? undefined : long - short;
  }
  return known(series[id], month);
}

export type Episode = { month: number; distance: number };

type Table = Map<number, number[]>;

export class Comparison {
  private readonly table: Table = new Map();
  private readonly spread: number[];
  /** Dernier mois décrit. */
  readonly last: number;

  constructor(series: Series, last: number) {
    for (let month = FIRST; month <= last; month++) {
      const values = MEASURES.map((id) => measure(series, id, month));
      if (values.every((v): v is number => v !== undefined)) this.table.set(month, values);
    }
    this.last = Math.max(...this.table.keys(), 0);
    this.spread = MEASURES.map((_, k) => {
      const sorted = [...this.table.values()].map((values) => values[k]).sort((a, b) => a - b);
      const at = (share: number) => sorted[Math.floor(share * (sorted.length - 1))] ?? 0;
      return (at(0.84) - at(0.16)) / 2 || 1;
    });
  }

  values(month: number): number[] | undefined {
    return this.table.get(month);
  }

  /** Écart de chaque mesure, en dispersions habituelles. */
  gaps(a: number, b: number): number[] {
    const [first, second] = [this.table.get(a), this.table.get(b)];
    return first && second ? first.map((v, k) => (second[k] - v) / this.spread[k]) : [];
  }

  /** `without` : rang d'une mesure à ignorer. */
  distance(a: number, b: number, without = -1): number {
    const gaps = this.gaps(a, b).filter((_, k) => k !== without);
    return Math.sqrt(gaps.reduce((sum, gap) => sum + Math.min(CLIP, Math.abs(gap)) ** 2, 0) / gaps.length);
  }

  /** Passé trop court (2001 à mi-2005) : `nearest` cherche alors dans les mois qui ont suivi. */
  isEarly(month: number): boolean {
    return month - APART - FIRST + 1 < ENOUGH;
  }

  /** Mois auxquels `month` est comparé. */
  candidates(month: number): number[] {
    const early = this.isEarly(month);
    return [...this.table.keys()].filter((other) =>
      early ? other >= month + APART && other <= this.last - FOLLOWED_BY : other <= month - APART,
    );
  }

  /** Les `count` épisodes les plus proches, à un an les uns des autres. */
  nearest(month: number, count = 3, without = -1): Episode[] {
    if (!this.table.has(month)) return [];
    const all = this.candidates(month)
      .map((other) => ({ month: other, distance: this.distance(month, other, without) }))
      .sort((a, b) => a.distance - b.distance);
    const kept: Episode[] = [];
    for (const episode of all) {
      if (kept.length === count) break;
      if (kept.every((k) => Math.abs(k.month - episode.month) >= BETWEEN)) kept.push(episode);
    }
    return kept;
  }
}

// ---------- Prévu et réel ----------

export const FORECASTS = ["hicp", "gdp", "unemployment"] as const;
export type Forecasted = (typeof FORECASTS)[number];

/** Une édition : prévisions de l'année en cours et des suivantes, en %. */
export type PastEdition = { edition: string; values: Record<Forecasted, number[]> };

/** Édition reçue par Rust, plus récente que le fichier : toutes ses années, passées comprises. */
export type NewEdition = { edition: string; values: Record<Forecasted, Record<string, number>> };

const yearOf = (edition: string) => Number(edition.slice(0, 4));

export class Forecasts {
  readonly editions: PastEdition[];
  private readonly outcomes: Record<Forecasted, Map<number, number>>;

  constructor(added: NewEdition[] = []) {
    const tenth = (values: number[]) => values.map((v) => v / 10);
    this.outcomes = Object.fromEntries(
      FORECASTS.map((id) => [id, new Map(past.actual[id].map((v, k) => [past.actualFrom + k, v / 10]))]),
    ) as Record<Forecasted, Map<number, number>>;
    const embedded = (past.editions as [string, number[], number[], number[]][]).map(([edition, hicp, gdp, unemployment]) => ({
      edition,
      values: { hicp: tenth(hicp), gdp: tenth(gdp), unemployment: tenth(unemployment) },
    }));
    const recent = [...added].sort((a, b) => a.edition.localeCompare(b.edition));
    const more = recent.map(({ edition, values }) => {
      const year = yearOf(edition);
      const ahead = (id: Forecasted) => [0, 1, 2, 3].flatMap((k) => values[id]?.[year + k] ?? []);
      // Années terminées : le chiffre de l'édition la plus récente.
      for (const id of FORECASTS) {
        for (const [known, value] of Object.entries(values[id] ?? {})) if (Number(known) < year) this.outcomes[id].set(Number(known), value);
      }
      return { edition, values: { hicp: ahead("hicp"), gdp: ahead("gdp"), unemployment: ahead("unemployment") } };
    });
    const last = embedded[embedded.length - 1].edition;
    this.editions = [...embedded, ...more.filter(({ edition }) => edition > last)];
  }

  /** Dernière édition parue au mois `month`. */
  at(month: number): PastEdition | undefined {
    return this.editions.filter(({ edition }) => monthOf(edition) <= month).pop();
  }

  /** Chiffre d'une année terminée. */
  outcome(id: Forecasted, year: number): number | undefined {
    return this.outcomes[id].get(year);
  }

  /** Prévision pour l'année suivante, et ce qui s'est passé. */
  nextYear(edition: PastEdition, id: Forecasted): { year: number; expected: number; actual: number | undefined } | undefined {
    const year = yearOf(edition.edition) + 1;
    const expected = edition.values[id][1];
    return expected === undefined ? undefined : { year, expected, actual: this.outcome(id, year) };
  }

  /** Écart moyen, sans signe, des prévisions pour l'année suivante faites à la même saison. */
  usualError(edition: PastEdition, id: Forecasted): { error: number; count: number } {
    const season = edition.edition.slice(5);
    const errors = this.editions
      .filter((e) => e.edition.endsWith(`-${season}`))
      .flatMap((e) => {
        const next = this.nextYear(e, id);
        return next?.actual === undefined ? [] : [Math.abs(next.actual - next.expected)];
      });
    return { error: errors.reduce((sum, e) => sum + e, 0) / Math.max(1, errors.length), count: errors.length };
  }
}
