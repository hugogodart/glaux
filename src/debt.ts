// Dette publique : ce qui la fait monter ou baisser, et sa trajectoire sur 10 ans.
//
//   dette(n) = dette(n−1) × (1 + taux payé) / (1 + croissance) − solde primaire
//
// - Taux payé : intérêts / dette de l'année d'avant. Chaque année, une part de la dette égale à
//   1 / durée moyenne passe au taux des nouveaux emprunts. Contrôle du 24/12/2026, de novembre 2021
//   à novembre 2026, avec les taux des titres publiés par la BCE : France 2,22 % calculés contre
//   2,15 % observés, Espagne 2,45 contre 2,43, Pays-Bas 2,00 contre 2,00, Belgique 2,39 contre
//   2,44 ; moins bon pour l'Allemagne (1,63 contre 1,88) et l'Italie (2,63 contre 3,04), et faux
//   pour le Portugal (2,76 contre 1,63).
// - Solde primaire : solde public sans les intérêts ; l'objectif est atteint en 5 ans, en ligne
//   droite.
// Non compris : l'effet d'un effort budgétaire sur la croissance, et les opérations financières de
// l'État (prêts, participations, trésorerie), qui font aussi bouger la dette.

import type { DebtArea, DebtQuarter } from "./types";

export const YEARS = 10;
const RAMP = 5;

/** Croissance en valeur, taux des nouveaux emprunts et objectif de solde primaire, en %. */
export type Assumptions = { growth: number; market: number; primary: number };

export type Year = { debt: number; rate: number; primary: number };

export const last = (area: DebtArea): DebtQuarter => area.quarters[area.quarters.length - 1];
export const primaryOf = (q: DebtQuarter): number => q.balance + q.interest;

/** Solde primaire qui laisse la dette au même niveau, avec le taux et la croissance du moment. */
export function stabilising(debt: number, rate: number, growth: number): number {
  return (debt * (rate - growth)) / (100 + growth);
}

/** Écart entre ce solde et le solde primaire : positif, la dette monte. */
export const effort = (q: DebtQuarter): number => stabilising(q.debt, q.rate, q.growth) - primaryOf(q);

/** Aujourd'hui, puis les 10 années suivantes. */
export function project(area: DebtArea, a: Assumptions): Year[] {
  const start = last(area);
  const from = primaryOf(start);
  const years: Year[] = [{ debt: start.debt, rate: start.rate, primary: from }];
  for (let n = 1; n <= YEARS; n++) {
    const previous = years[n - 1];
    const rate = previous.rate + (a.market - previous.rate) / area.maturity;
    const primary = from + (a.primary - from) * Math.min(1, n / RAMP);
    const debt = Math.max(0, (previous.debt * (100 + rate)) / (100 + a.growth) - primary);
    years.push({ debt, rate, primary });
  }
  return years;
}

/** Objectif de solde primaire pour que la dette ne bouge plus la dernière année. */
export function stableTarget(area: DebtArea, a: Assumptions): number {
  let [low, high] = [-30, 30];
  for (let k = 0; k < 60; k++) {
    const middle = (low + high) / 2;
    const years = project(area, { ...a, primary: middle });
    if (years[YEARS].debt > years[YEARS - 1].debt) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
