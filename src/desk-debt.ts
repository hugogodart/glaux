// Écran « Dette publique » : où en sont la zone euro et 8 pays, le taux payé face à la croissance,
// et la trajectoire de la dette sur 10 ans selon trois réglages. Calculs : debt.ts et debt.rs.

import { COLORS, renderDetailChart, screenColor, type ChartSeries } from "./chart";
import { YEARS, effort, last, primaryOf, project, stableTarget, type Assumptions, type Year } from "./debt";
import { renderDebtImage } from "./desk-export";
import { isShown, setHeading } from "./desk-heading";
import { debt } from "./desk-source";
import { $, el, setText } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent } from "./format";
import { td } from "./i18n-desk";
import { COUNTRY_CODES, type Display } from "./indicators";
import { choosePlace, fromEurostat, place, toEurostat } from "./place";
import type { DebtArea, Observation } from "./types";

type Lever = keyof Assumptions;
const LEVERS: Lever[] = ["growth", "market", "primary"];
/** Bornes et pas des curseurs, en %. */
const RANGES: Record<Lever, [number, number, number]> = { growth: [-1, 8, 0.1], market: [0, 8, 0.1], primary: [-6, 6, 0.1] };
/** Le premier est celui du départ : une croissance moyenne plutôt que celle, plus instable, d'un an. */
const PRESETS = ["average", "recent", "shock", "stable"] as const;
type Preset = (typeof PRESETS)[number];
const SHOCK = 2;
/** Trimestres publiés montrés avant la projection. */
const PAST = 40;
/** En dessous, la dette est dite stable, en points de PIB. */
const SAME = 0.25;

const DEBT: Display = { label: "", hint: "", explanation: "", kind: "rate", decimals: 1, monthly: true };

let chosen = "FR";
let assumptions: Assumptions | null = null;

const areas = () => debt.value?.data ?? [];
const current = () => areas().find((a) => a.code === chosen) ?? areas()[0];
const nameOf = (code: string) => (code === "EA" ? td().euroArea : (td().countries[code] ?? code));
const points = (value: number) => formatNumber(value, 1, true);
/** L'écart de deux chiffres affichés avec une décimale est celui que le lecteur recalcule. */
const round = (value: number) => Math.round(value * 10) / 10;

function clamp(lever: Lever, value: number): number {
  const [min, max] = RANGES[lever];
  return round(Math.min(max, Math.max(min, value)));
}

function preset(area: DebtArea, name: Preset): Assumptions {
  const now = last(area);
  const base = { growth: clamp("growth", area.growth10 ?? now.growth), market: clamp("market", area.issuance), primary: clamp("primary", primaryOf(now)) };
  if (name === "recent") return { ...base, growth: clamp("growth", now.growth) };
  if (name === "shock") return { ...base, market: clamp("market", area.issuance + SHOCK) };
  // Garde la croissance et le taux choisis : seul le solde primaire est cherché.
  if (name === "stable") {
    const kept = { ...(assumptions ?? base) };
    return { ...kept, primary: clamp("primary", stableTarget(area, kept)) };
  }
  return base;
}

function chooseAssumptions(area: DebtArea): Assumptions {
  assumptions ??= preset(area, "average");
  return assumptions;
}

// ---------- Phrases ----------

function titleText(area: DebtArea): string {
  const texts = td();
  const now = last(area);
  const gap = round(effort(now));
  const level = formatPercent(now.debt);
  const name = nameOf(area.code);
  if (Math.abs(gap) < SAME) return texts.debtStable(name, level);
  return gap > 0 ? texts.debtRising(name, level, gap, formatNumber(gap, 1)) : texts.debtFalling(name, level, -gap, formatNumber(-gap, 1));
}

function subText(area: DebtArea): string {
  const now = last(area);
  return td().debtSub(formatPercent(now.rate), formatPercent(now.growth), round(now.rate) - round(now.growth));
}

// ---------- Tableau ----------

type Line = { area: DebtArea; cells: string[]; color: string };

function lines(): Line[] {
  return areas().map((area) => {
    const now = last(area);
    const before = area.quarters[area.quarters.length - 5];
    const need = effort(now);
    return {
      area,
      cells: [
        nameOf(area.code),
        formatPercent(now.debt),
        before ? points(round(now.debt) - round(before.debt)) : "",
        points(now.balance),
        formatPercent(now.rate),
        formatPercent(now.growth),
        points(primaryOf(now)),
        points(need),
      ],
      color: need > SAME ? COLORS.energie : need < -SAME ? COLORS.services : COLORS.gris,
    };
  });
}

function renderTable(): void {
  const texts = td();
  const head = el(
    "tr",
    "",
    ...texts.debtHead.map(([name, hint]) => {
      const cell = el("th", "", name);
      if (hint) cell.setAttribute("data-tooltip", hint);
      return cell;
    }),
  );
  const rows = lines().map(({ area, cells, color }) => {
    const pick = el("button", "banks__name", cells[0]);
    pick.type = "button";
    pick.setAttribute("aria-pressed", String(area.code === chosen));
    const name = el("th", "", pick);
    name.scope = "row";
    const need = el("span", "key", cells[7]);
    need.style.setProperty("--key", screenColor(color));
    const row = el(
      "tr",
      area.code === current()?.code ? "is-selected" : "",
      name,
      ...cells.slice(1, 7).map((cell, k) => el("td", k === 0 ? "is-main" : "", cell)),
      el("td", "", need),
    );
    row.dataset.code = area.code;
    return row;
  });
  $("debt-table")?.replaceChildren(el("thead", "", head), el("tbody", "", ...rows));
}

// ---------- Courbes ----------

const [RATE_COLOR, GROWTH_COLOR] = [COLORS.energie, COLORS.services];

function key(name: string, color: string, className = "key"): HTMLElement {
  const node = el("span", className, name);
  node.style.setProperty("--key", screenColor(color));
  return node;
}

/** Taux payé et croissance : tant que la croissance est au-dessus, la dette fond d'elle-même. */
function renderRates(area: DebtArea): void {
  const node = $("debt-rates");
  if (!node) return;
  const texts = td();
  setText("debt-rates-title", texts.debtRates(nameOf(area.code)));
  const now = last(area);
  const read = (date: string, rate: number, growth: number) =>
    setText("debt-rates-readout", `${formatFullPeriod(date, true)} : ${formatPercent(rate)} / ${formatPercent(growth)}`);
  const idle = () => read(now.period, now.rate, now.growth);
  idle();
  $("debt-rates-legend")?.replaceChildren(key(texts.rateKey, RATE_COLOR), key(texts.growthKey, GROWTH_COLOR));
  const series: ChartSeries[] = [
    { points: area.quarters.map((q) => ({ date: q.period, value: q.growth })), color: GROWTH_COLOR },
    { points: area.quarters.map((q) => ({ date: q.period, value: q.rate })), color: RATE_COLOR },
  ];
  const onHover = (date: string | null, values: (number | null)[]) => {
    const [growth, rate] = values;
    if (!date || typeof growth !== "number" || typeof rate !== "number") idle();
    else read(date, rate, growth);
  };
  node.replaceChildren(renderDetailChart(series, DEBT, 300, node.clientWidth || 420, Math.max(150, node.clientHeight), onHover));
}

function quarterAfter(period: string, quarters: number): string {
  const [year, quarter] = period.split("-Q").map(Number);
  const rank = year * 4 + quarter - 1 + quarters;
  return `${Math.floor(rank / 4)}-Q${(rank % 4) + 1}`;
}

/** Dix ans publiés, puis la projection (une valeur par trimestre, en ligne droite dans l'année). */
function pathSeries(area: DebtArea, years: Year[]): ChartSeries[] {
  const start = last(area).period;
  const future: Observation[] = Array.from({ length: YEARS * 4 + 1 }, (_, k) => {
    const [n, part] = [Math.floor(k / 4), (k % 4) / 4];
    const next = years[Math.min(YEARS, n + 1)];
    return { date: quarterAfter(start, k), value: years[n].debt + (next.debt - years[n].debt) * part };
  });
  const past = area.quarters.slice(-PAST - 1).map((q) => ({ date: q.period, value: q.debt }));
  return [
    { points: past, color: COLORS.accent },
    { points: future, color: COLORS.accent, dashed: true },
  ];
}

function renderPath(area: DebtArea, years: Year[]): void {
  const node = $("debt-path");
  if (!node) return;
  const texts = td();
  const [start, end] = [last(area).period, quarterAfter(last(area).period, YEARS * 4)];
  const read = (date: string, value: number) =>
    setText("debt-path-readout", `${formatFullPeriod(date, true)} : ${formatPercent(value)}${date > start ? ` (${texts.projected})` : ""}`);
  read(end, years[YEARS].debt);
  const onHover = (date: string | null, [past, future]: (number | null)[]) => {
    const value = past ?? future;
    if (!date || typeof value !== "number") read(end, years[YEARS].debt);
    else read(date, value);
  };
  node.replaceChildren(
    renderDetailChart(pathSeries(area, years), DEBT, 240, node.clientWidth || 420, Math.max(170, node.clientHeight), onHover),
  );
}

// ---------- Réglages ----------

const leverText = (lever: Lever, a: Assumptions) => formatPercent(a[lever], 1, lever === "primary");

function renderControls(area: DebtArea, a: Assumptions): void {
  const texts = td();
  const hints: Record<Lever, string> = {
    growth: texts.debtGrowthHint(formatPercent(last(area).growth), area.growth10 === null ? "—" : formatPercent(area.growth10)),
    market: texts.debtMarketHint(formatPercent(area.issuance), formatFullPeriod(area.issuance_month, true), formatNumber(area.maturity, 1)),
    primary: texts.debtPrimaryHint(points(primaryOf(last(area)))),
  };
  for (const lever of LEVERS) {
    const input = $(`debt-${lever}`) as HTMLInputElement | null;
    const shown = leverText(lever, a);
    if (input && document.activeElement !== input) input.value = String(a[lever]);
    input?.setAttribute("aria-valuetext", shown);
    input?.closest("label")?.setAttribute("data-tooltip", hints[lever]);
    setText(`debt-${lever}-name`, texts.debtLevers[lever]);
    setText(`debt-${lever}-value`, shown);
  }
  document.querySelectorAll<HTMLButtonElement>("#debt-presets button").forEach((button) => {
    const name = button.dataset.value as Preset;
    const wanted = preset(area, name);
    const same = LEVERS.every((lever) => Math.abs(wanted[lever] - a[lever]) < 0.05);
    button.textContent = texts.debtPresets[name];
    button.classList.toggle("is-active", same);
    button.setAttribute("aria-pressed", String(same));
  });
}

function tiles(area: DebtArea, years: Year[], a: Assumptions): [string, string][] {
  const texts = td();
  const end = years[YEARS];
  const year = Number(last(area).period.slice(0, 4)) + YEARS;
  const target = stableTarget(area, a);
  const interest = (end.rate * years[YEARS - 1].debt) / (100 + a.growth);
  return [
    [formatPercent(end.debt), texts.debtThen(year, formatPercent(years[0].debt))],
    [formatPercent(interest), texts.interestThen(year, formatPercent(last(area).interest))],
    [points(target), texts.stableThen(points(primaryOf(last(area))))],
  ];
}

function renderSimulation(): void {
  const area = current();
  if (!area) return;
  const a = chooseAssumptions(area);
  const years = project(area, a);
  renderControls(area, a);
  $("debt-tiles")?.replaceChildren(
    ...tiles(area, years, a).map(([value, text]) => el("div", "", el("b", "", value), el("span", "soft", text))),
  );
  if (isShown("debt")) renderPath(area, years);
}

// ---------- Écran ----------

function render(): void {
  const texts = td();
  const area = current();
  $("debt-content")?.toggleAttribute("hidden", !area);
  $("debt-empty")?.toggleAttribute("hidden", !!area);
  setText("debt-empty", debt.error ? texts.unavailable : texts.loading);
  if (!area) {
    setHeading("debt", texts.screens.debt);
    return;
  }
  setHeading("debt", titleText(area), subText(area));
  if (!isShown("debt")) return;
  setText("debt-note", texts.debtNote(formatFullPeriod(last(area).period, true)));
  setText("debt-path-title", texts.debtPath(nameOf(area.code)));
  setText("debt-limits", texts.debtLimits);
  renderTable();
  renderRates(area);
  renderSimulation();
}

export async function debtPng(): Promise<Uint8Array | null> {
  const area = current();
  if (!area) return null;
  const texts = td();
  const a = chooseAssumptions(area);
  const years = project(area, a);
  return renderDebtImage({
    title: titleText(area),
    note: subText(area),
    head: texts.debtHead.map(([name]) => name),
    rows: lines().map(({ cells, color }) => ({ cells, color })),
    chartTitle: texts.debtPath(nameOf(area.code)),
    assumptions: LEVERS.map((lever) => `${texts.debtLevers[lever]} ${leverText(lever, a)}`),
    series: pathSeries(area, years),
    display: DEBT,
    tiles: tiles(area, years, a),
    limits: texts.debtLimits,
    source: texts.debtSource,
  });
}

export function loadDebt(): void {
  // Pays choisi sur un autre écran, s'il est suivi ici.
  const code = place();
  const area = code === "" ? "EA" : code && COUNTRY_CODES.includes(code) ? toEurostat(code) : chosen;
  if (area !== chosen) [chosen, assumptions] = [area, null];
  void debt.load(render);
  render();
}

export function resizeDebt(): void {
  const area = current();
  if (!area) return;
  renderRates(area);
  renderSimulation();
}

function change(next: Assumptions): void {
  assumptions = next;
  renderSimulation();
}

export function setupDebt(): void {
  $("debt-levers")?.append(
    ...LEVERS.map((lever) => {
      const [min, max, step] = RANGES[lever];
      const input = el("input");
      Object.assign(input, { type: "range", id: `debt-${lever}`, min: String(min), max: String(max), step: String(step) });
      const [name, value] = [el("span"), el("output")];
      name.id = `debt-${lever}-name`;
      value.id = `debt-${lever}-value`;
      input.addEventListener("input", () => {
        const area = current();
        if (area) change({ ...chooseAssumptions(area), [lever]: Number(input.value) });
      });
      return el("label", "pace", el("span", "pace__head", name, value), input);
    }),
  );
  $("debt-presets")?.append(
    ...PRESETS.map((name) => {
      const button = el("button", "choice");
      button.type = "button";
      button.dataset.value = name;
      return button;
    }),
  );
  $("debt-presets")?.addEventListener("click", (event) => {
    const name = (event.target as Element | null)?.closest<HTMLElement>("button")?.dataset.value as Preset | undefined;
    const area = current();
    if (name && area) change(preset(area, name));
  });
  $("debt-table")?.addEventListener("click", (event) => {
    const code = (event.target as Element | null)?.closest<HTMLElement>("tr[data-code]")?.dataset.code;
    if (!code || code === current()?.code) return;
    chosen = code;
    // Autre pays : on repart de ses propres chiffres.
    assumptions = null;
    choosePlace(code === "EA" ? undefined : fromEurostat(code));
    render();
  });
}
