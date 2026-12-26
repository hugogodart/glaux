// Onglet « Règle de Taylor » de la fenêtre « Conjoncture » : le taux que donne la règle avec les
// derniers chiffres, comparé au taux de dépôt de la BCE. Les hypothèses se règlent ; le calcul se
// fait ici, à partir des chiffres mensuels de Rust (src-tauri/src/taylor.rs).
//
//   taux = neutre + inflation + a × (inflation − 2) + b × écart d'activité
//   écart d'activité = 2 × (chômage d'équilibre − chômage)

import { invoke } from "@tauri-apps/api/core";

import { COLORS, renderDetailChart, type ChartSeries } from "./chart";
import { renderTaylorImage, type TaylorImage } from "./desk-export";
import { setHeading } from "./desk-heading";
import { formatFullPeriod, formatNumber, formatValue } from "./format";
import { t } from "./i18n";
import { td } from "./i18n-desk";
import type { Display } from "./indicators";
import type { TaylorMonth, TaylorView } from "./types";

const TARGET = 2;
/** Loi d'Okun, approximation courante : 1 point de chômage ≈ 2 points de PIB. */
const OKUN = 2;
/** Estimations du taux neutre réel de la zone euro par la BCE : de −0,5 à 0,5 %. */
const NEUTRAL_MARGIN = 0.5;
const MONTHS = 120;
/** Poids de l'activité : règle de 1993, et « approche équilibrée » (Taylor, 1999). */
const WEIGHTS = [0.5, 1];

type Measure = "core" | "hicp";

export type Assumptions = {
  measure: Measure;
  /** Taux neutre réel, en %. */
  neutral: number;
  /** Décalage du chômage d'équilibre par rapport à l'estimation de la Commission, en points. */
  naturalShift: number;
  inflationWeight: number;
  activityWeight: number;
};

const DEFAULTS: Assumptions = {
  measure: "core",
  neutral: 0,
  naturalShift: 0,
  inflationWeight: 0.5,
  activityWeight: 0.5,
};

export type Terms = {
  inflation: number;
  neutral: number;
  inflationGap: number;
  activityGap: number;
  inflationPart: number;
  activityPart: number;
  rate: number;
};

/** Taux donné par la règle un mois donné, terme par terme (null : chiffre manquant). */
export function taylorTerms(month: TaylorMonth, rule: Assumptions): Terms | null {
  const inflation = month[rule.measure];
  if (inflation === null || !month.unemployment) return null;
  const inflationGap = inflation - TARGET;
  const activityGap = OKUN * (month.natural + rule.naturalShift - month.unemployment.value);
  const inflationPart = rule.inflationWeight * inflationGap;
  const activityPart = rule.activityWeight * activityGap;
  const rate = rule.neutral + inflation + inflationPart + activityPart;
  return { inflation, neutral: rule.neutral, inflationGap, activityGap, inflationPart, activityPart, rate };
}

// ---------- État ----------

const STORAGE_KEY = "glaux.desk.taylor";
/** Écart en dessous duquel la règle et la BCE sont dites au même niveau. */
const SAME = 0.125;

let view: TaylorView | null = null;
let rule: Assumptions = saved();
let request = 0;

/** Hypothèses de la dernière fois ; une valeur illisible reprend sa valeur par défaut. */
function saved(): Assumptions {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Assumptions>;
    const number = (key: "neutral" | "naturalShift" | "inflationWeight" | "activityWeight") => {
      const value = stored[key];
      return typeof value === "number" && Number.isFinite(value) ? value : DEFAULTS[key];
    };
    return {
      measure: stored.measure === "hicp" ? "hicp" : "core",
      neutral: number("neutral"),
      naturalShift: number("naturalShift"),
      inflationWeight: number("inflationWeight"),
      activityWeight: number("activityWeight"),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function keepRule(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rule));
  } catch {
    // Stockage indisponible : les réglages valent pour cette session.
  }
}

const $ = (id: string) => document.getElementById(id);
const slider = (id: string) => $(id) as HTMLInputElement | null;

function setText(id: string, text: string): void {
  const node = $(id);
  if (node) node.textContent = text;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

// ---------- Résultat ----------

const percent = (value: number, decimals = 2) => formatValue(value, RATE, decimals);
const signed = (value: number, decimals = 2) => formatNumber(value, decimals, true);

/** Présentation d'un taux mensuel (celle du taux de dépôt, sans l'escalier quotidien). */
const RATE: Display = {
  label: "",
  hint: "",
  explanation: "",
  kind: "rate",
  decimals: 2,
  monthly: true,
};

type Result = { month: TaylorMonth; terms: Terms };

/** Dernier mois où la règle se calcule. */
function latestResult(): Result | null {
  for (const month of [...(view?.months ?? [])].reverse()) {
    const terms = taylorTerms(month, rule);
    if (terms) return { month, terms };
  }
  return null;
}

function comparison(terms: Terms): string {
  const strings = t();
  const current = view?.current;
  if (!current) return "";
  const gap = terms.rate - current.value;
  const rate = `${percent(current.value)} (${formatFullPeriod(current.date, false)})`;
  if (Math.abs(gap) < SAME) return strings.taylorSame(rate);
  return strings.taylorGap(strings.points(formatNumber(Math.abs(gap), 2)), gap > 0, rate);
}

function rangeText(terms: Terms): string {
  const around = rule.neutral === DEFAULTS.neutral;
  if (!around) return "";
  return t().taylorRange(
    percent(-NEUTRAL_MARGIN, 1),
    percent(NEUTRAL_MARGIN, 1),
    percent(terms.rate - NEUTRAL_MARGIN),
    percent(terms.rate + NEUTRAL_MARGIN),
  );
}

/** Le calcul, ligne par ligne : [terme, détail, points]. */
function termLines({ month, terms }: Result): [string, string, string][] {
  const strings = t();
  const weight = (value: number) => formatNumber(value, 1);
  const unemployment = month.unemployment;
  const natural = month.natural + rule.naturalShift;
  return [
    [strings.taylorNeutral, "", formatNumber(terms.neutral, 2)],
    [strings.taylorInflation[rule.measure], formatFullPeriod(month.period, true), signed(terms.inflation)],
    [
      strings.taylorInflationGap,
      `${weight(rule.inflationWeight)} × (${percent(terms.inflation, 1)} − ${percent(TARGET, 0)})`,
      signed(terms.inflationPart),
    ],
    [
      strings.taylorActivity,
      unemployment
        ? `${weight(rule.activityWeight)} × ${OKUN} × (${percent(natural, 1)} − ${percent(unemployment.value, 1)}), ` +
          strings.taylorUnemployment(formatFullPeriod(unemployment.date, true))
        : "",
      signed(terms.activityPart),
    ],
  ];
}

function renderResult(result: Result): void {
  const strings = t();
  const { rate } = result.terms;
  const current = view?.current;
  // « À peu près » : moins d'un demi-mouvement habituel de la BCE (0,25 point).
  if (current) {
    const same = Math.abs(rate - current.value) < SAME;
    setHeading("taylor", td().taylorTitle(percent(rate), percent(current.value), same), rangeText(result.terms));
  }
  const body = el("tbody", "");
  for (const [name, detail, value] of termLines(result)) {
    const row = el("tr", "");
    const head = el("th", "", name);
    head.scope = "row";
    row.append(head, el("td", "taylor__calc", detail), el("td", "is-main", value));
    body.append(row);
  }
  const total = el("tr", "taylor__total");
  total.append(el("th", "", strings.taylorTotal), el("td", ""), el("td", "is-main", percent(result.terms.rate)));
  body.append(total);
  $("taylor-terms")?.replaceChildren(body);
}

/** Quatre variantes : deux mesures d'inflation × deux poids de l'activité. */
function variants(month: TaylorMonth): { measure: Measure; rates: string[] }[] {
  return (["core", "hicp"] as Measure[]).map((measure) => ({
    measure,
    rates: WEIGHTS.map((activityWeight) => {
      const terms = taylorTerms(month, { ...rule, measure, activityWeight, inflationWeight: 0.5 });
      return terms ? percent(terms.rate) : "—";
    }),
  }));
}

function renderVariants(month: TaylorMonth): void {
  const strings = t();
  const head = el("thead", "");
  const header = el("tr", "");
  header.append(el("th", "", strings.taylorVariants), ...strings.taylorRules.map((name) => el("th", "", name)));
  head.append(header);
  const body = el("tbody", "");
  for (const { measure, rates } of variants(month)) {
    const row = el("tr", "");
    const name = el("th", "", strings.taylorInflation[measure]);
    name.scope = "row";
    row.append(name, ...rates.map((rate) => el("td", "is-main", rate)));
    body.append(row);
  }
  $("taylor-variants")?.replaceChildren(head, body);
}

// ---------- Courbe ----------

/** Taux de dépôt (pointillés) et règle, mois par mois, avec les hypothèses choisies. */
function chartSeries(): ChartSeries[] {
  const months = view?.months ?? [];
  const deposit = months.flatMap(({ period, deposit }) => (deposit === null ? [] : [{ date: period, value: deposit }]));
  const points = months.flatMap((month) => {
    const terms = taylorTerms(month, rule);
    return terms ? [{ date: month.period, value: terms.rate }] : [];
  });
  return [
    { points: deposit, color: COLORS.doux, dashed: true },
    { points, color: COLORS.accent },
  ];
}

export function renderTaylorChart(): void {
  const chart = $("taylor-chart");
  if (!chart || !view) return;
  const strings = t();
  const idle = strings.taylorDashed;
  setText("taylor-readout", idle);
  const onHover = (date: string | null, [deposit, rate]: (number | null)[]) => {
    if (!date || (rate ?? null) === null) {
      setText("taylor-readout", idle);
      return;
    }
    const other = (deposit ?? null) === null ? "—" : percent(deposit as number);
    setText("taylor-readout", strings.taylorReadout(formatFullPeriod(date, true), percent(rate as number), other));
  };
  const [width, height] = [chart.clientWidth || 600, Math.max(170, chart.clientHeight)];
  chart.replaceChildren(renderDetailChart(chartSeries(), RATE, MONTHS, width, height, onHover));
}

// ---------- Réglages ----------

/** Chômage d'équilibre de l'année en cours (dernier mois affiché), sans décalage. */
function officialNatural(): number {
  const months = view?.months ?? [];
  return months[months.length - 1]?.natural ?? 6.5;
}

function renderControls(): void {
  const strings = t();
  document.querySelectorAll<HTMLButtonElement>("#taylor-measure button").forEach((button) => {
    const measure = button.dataset.measure as Measure;
    button.textContent = strings.taylorMeasures[measure];
    button.classList.toggle("is-active", measure === rule.measure);
    button.setAttribute("aria-pressed", String(measure === rule.measure));
  });
  const official = officialNatural();
  const values: [string, number, string][] = [
    ["neutral", rule.neutral, percent(rule.neutral, 1)],
    ["natural", official + rule.naturalShift, percent(official + rule.naturalShift, 1)],
    ["inflation", rule.inflationWeight, formatNumber(rule.inflationWeight, 1)],
    ["activity", rule.activityWeight, formatNumber(rule.activityWeight, 1)],
  ];
  for (const [name, value, text] of values) {
    const input = slider(`taylor-${name}`);
    if (input && document.activeElement !== input) input.value = String(value);
    input?.setAttribute("aria-valuetext", text);
    setText(`taylor-${name}-value`, text);
  }
  const texts: Record<string, string> = {
    "taylor-title": strings.taylorAssumptions,
    "taylor-measure-label": strings.taylorMeasure,
    "taylor-neutral-label": strings.taylorNeutral,
    "taylor-neutral-hint": strings.taylorNeutralHint,
    "taylor-natural-label": strings.taylorNatural,
    "taylor-natural-hint": view
      ? strings.taylorNaturalHint(percent(official, 1), formatFullPeriod(view.naturalEdition, true))
      : "",
    "taylor-inflation-label": strings.taylorInflationWeight,
    "taylor-activity-label": strings.taylorActivityWeight,
    "taylor-activity-hint": strings.taylorActivityHint,
    "taylor-reset": strings.taylorReset,
    "taylor-limits": strings.taylorLimits,
    "taylor-chart-title": strings.taylorChart,
  };
  for (const [id, text] of Object.entries(texts)) setText(id, text);
  const unchanged = (Object.keys(DEFAULTS) as (keyof Assumptions)[]).every((key) => rule[key] === DEFAULTS[key]);
  $("taylor-reset")?.toggleAttribute("disabled", unchanged);
}

function render(): void {
  renderControls();
  const result = latestResult();
  $("taylor-result")?.toggleAttribute("hidden", !result);
  const empty = $("taylor-empty");
  if (empty) {
    empty.hidden = result !== null;
    empty.textContent = t().mapEmpty;
  }
  if (!result) return;
  renderResult(result);
  renderVariants(result.month);
  renderTaylorChart();
}

function change(next: Partial<Assumptions>): void {
  rule = { ...rule, ...next };
  keepRule();
  render();
}

/** Comme la carte : le cache d'abord, puis les historiques de 10 ans s'ils manquent. */
export async function loadTaylor(): Promise<void> {
  const current = ++request;
  for (const complete of ["cache", "eurostat", "all"]) {
    try {
      const next = await invoke<TaylorView | null>("get_taylor", { complete });
      if (current !== request) return;
      if (next) view = next;
      render();
      if (!next || next.months.length === 0) return;
    } catch (err) {
      console.error("Règle de Taylor indisponible :", err);
      if (current === request) render();
      return;
    }
  }
}

export function setupTaylor(): void {
  $("taylor-measure")?.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-measure]");
    if (button) change({ measure: button.dataset.measure === "hicp" ? "hicp" : "core" });
  });
  const round = (value: number) => Number(value.toFixed(2));
  const settings: Record<string, (value: number) => Partial<Assumptions>> = {
    neutral: (neutral) => ({ neutral }),
    natural: (value) => ({ naturalShift: round(value - officialNatural()) }),
    inflation: (inflationWeight) => ({ inflationWeight }),
    activity: (activityWeight) => ({ activityWeight }),
  };
  for (const [name, setting] of Object.entries(settings)) {
    slider(`taylor-${name}`)?.addEventListener("input", (event) => {
      change(setting(round(Number((event.target as HTMLInputElement).value))));
    });
  }
  $("taylor-reset")?.addEventListener("click", () => {
    (document.activeElement as HTMLElement | null)?.blur();
    change({ ...DEFAULTS });
  });
}

// ---------- Image ----------

export async function taylorPng(): Promise<Uint8Array | null> {
  const result = latestResult();
  if (!result) return null;
  const strings = t();
  const image: TaylorImage = {
    title: strings.taylorImageTitle,
    result: `${strings.taylorHeading} ${percent(result.terms.rate)}`,
    comparison: comparison(result.terms),
    assumptions: strings.taylorImageRule(
      strings.taylorInflation[rule.measure].toLowerCase(),
      percent(rule.neutral, 1),
      percent(officialNatural() + rule.naturalShift, 1),
      formatNumber(rule.inflationWeight, 1),
      formatNumber(rule.activityWeight, 1),
    ),
    legend: strings.taylorDashed,
    display: RATE,
    months: MONTHS,
    series: chartSeries(),
    source: strings.taylorSource,
  };
  return renderTaylorImage(image);
}
