// Écran « Simulateur d'inflation » : un rythme de hausse des prix par composante, l'inflation qui
// en résulte mois par mois jusqu'à la fin de l'année prochaine, et la comparaison avec la BCE.
// Calcul : inflation.ts. Indices et poids : components.rs. Trajectoires de la BCE : projections.rs.

import { invoke } from "@tauri-apps/api/core";

import { renderSimulatorImage } from "./desk-export";
import { isShown, setHeading } from "./desk-heading";
import { components, outlook } from "./desk-source";
import { legend, publishedTotals } from "./desk-today";
import { $, el, keep, load, setText } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent, parsePeriod } from "./format";
import { locale } from "./i18n";
import { td } from "./i18n-desk";
import { PARTS, history, readPrices, recentPace, shift, simulate, yearAverage, type Paces, type Part, type Prices } from "./inflation";
import { renderStacked, type Stacked } from "./stacked";
import type { DashboardView, Observation, Quarter } from "./types";

/** Mois publiés montrés avant la simulation. */
const PAST = 35;
const RECENT = 6;

const RANGES: Record<Part, [number, number, number]> = {
  energy: [-30, 40, 1],
  services: [0, 6, 0.1],
  food: [-1, 8, 0.1],
  goods: [-1, 4, 0.1],
};
const STABLE: Paces = { energy: 0, services: 3, food: 2, goods: 1 };
const PRESETS: Record<string, Paces | null> = {
  stable: STABLE,
  recent: null, // calculé : rythme des 6 derniers mois
  shock: { energy: 20, services: 3.3, food: 3, goods: 1.5 },
  ease: { energy: -15, services: 2.8, food: 1.5, goods: 0.8 },
};
const SCENARIOS = ["baseline", "milder", "adverse", "severe", "none"];
const COLOR_NAMES = ["energie", "services", "aliments", "biens"];

let paces: Paces = readPaces();
let scenario = SCENARIOS.find((s) => s === load("glaux.simulator.ecb")) ?? "baseline";
let published: Observation[] = [];
let dashboard: () => DashboardView | null = () => null;

function readPaces(): Paces {
  try {
    const saved = JSON.parse(load("glaux.simulator") ?? "") as Partial<Paces>;
    return Object.fromEntries(
      PARTS.map((part) => {
        const [value, [min, max]] = [Number(saved[part] ?? NaN), RANGES[part]];
        return [part, Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : STABLE[part]];
      }),
    ) as Paces;
  } catch {
    return { ...STABLE };
  }
}

const decimalsOf = (part: Part) => (RANGES[part][2] < 1 ? 1 : 0);

function recent(prices: Prices): Paces {
  return Object.fromEntries(
    PARTS.map((part) => {
      const [min, max, step] = RANGES[part];
      const value = Math.round(recentPace(prices, part, RECENT) / step) * step;
      return [part, Math.min(max, Math.max(min, Number(value.toFixed(1))))];
    }),
  ) as Paces;
}

function presetPaces(name: string, prices: Prices): Paces {
  return PRESETS[name] ?? recent(prices);
}

/** Trimestres de la trajectoire choisie. Scénarios : ils ne commencent qu'au trimestre suivant. */
function ecbQuarters(): Quarter[] {
  const edition = outlook.value?.editions[outlook.value.editions.length - 1];
  if (!edition || scenario === "none") return [];
  if (scenario === "baseline") return edition.quarters;
  const other = edition.scenarios.find((s) => s.name === scenario)?.quarters ?? [];
  return [...edition.quarters.filter((q) => q.period < (other[0]?.period ?? "")), ...other];
}

type Result = { chart: Stacked; year: number; average: number; ecb: number | undefined; end: number };

function compute(prices: Prices): Result {
  const past = history(prices, PAST);
  const result = simulate(prices, paces);
  const months = [...past, ...result.months];
  const totals = [...publishedTotals(past, published), ...result.months.map((m) => m.total)];
  const rank = new Map(months.map((m, i) => [m.period, i]));
  const year = Number(result.prices.last.slice(0, 4));
  const quarters = ecbQuarters().filter((q) => q.hicp !== null);
  const reference = quarters.flatMap((q) => {
    const first = `${q.period.slice(0, 4)}-${String(Number(q.period.slice(6)) * 3 - 2).padStart(2, "0")}`;
    const [start, end] = [rank.get(first), rank.get(shift(first, 2))];
    // Seulement les trimestres encore simulés, en entier ou en partie.
    return start === undefined || end === undefined || end < past.length ? [] : [{ start, end, value: q.hicp ?? 0 }];
  });
  const annual = dashboard()?.forecasts?.find((s) => s.source === "ecb")?.values.find((v) => v.indicator === "hicp" && v.year === year)?.value;
  const own = quarters.filter((q) => q.period.startsWith(String(year))).map((q) => q.hicp ?? 0);
  const mean = own.length === 4 ? own.reduce((a, b) => a + b, 0) / 4 : undefined;
  return {
    chart: { months, totals, future: past.length, futureLabel: td().simulated, reference },
    year,
    average: yearAverage(result.prices, year),
    // Scénario central : la moyenne annuelle publiée ; autres : celle de leurs trimestres.
    ecb: scenario === "baseline" || scenario === "none" ? (annual ?? mean) : mean,
    end: totals[totals.length - 1],
  };
}

function monthName(period: string): string {
  const date = parsePeriod(period);
  return date ? new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(date) : period;
}

/** « prévision de la BCE pour 2027 (décembre 2026) », ou le nom du scénario choisi. */
function ecbText(year: number): string {
  const texts = td();
  if (scenario !== "baseline" && scenario !== "none") return texts.ecbOther(year, texts.scenarios[scenario]);
  const edition = outlook.value?.editions[outlook.value.editions.length - 1]?.edition;
  return texts.ecbAverage(year, edition ? monthName(edition) : "");
}

function renderControls(prices: Prices): void {
  const texts = td();
  const pace = recent(prices);
  PARTS.forEach((part, k) => {
    const input = $(`simulator-${part}`) as HTMLInputElement | null;
    const shown = formatPercent(paces[part], decimalsOf(part), true);
    if (input && document.activeElement !== input) input.value = String(paces[part]);
    input?.setAttribute("aria-valuetext", shown);
    input?.closest("label")?.setAttribute("data-tooltip", texts.paceHint(formatPercent(pace[part], decimalsOf(part), true)));
    setText(`simulator-${part}-name`, texts.parts[k]);
    setText(`simulator-${part}-value`, shown);
  });
  document.querySelectorAll<HTMLButtonElement>("#simulator-presets button").forEach((button) => {
    const name = button.dataset.value ?? "";
    const same = PARTS.every((part) => Math.abs(presetPaces(name, prices)[part] - paces[part]) < 0.05);
    button.textContent = texts.presets[name];
    button.classList.toggle("is-active", same);
    button.setAttribute("aria-pressed", String(same));
  });
  setText("simulator-ecb-label", texts.ecbScenario);
  const select = $("simulator-ecb") as HTMLSelectElement | null;
  const available = outlook.value?.editions[outlook.value.editions.length - 1]?.scenarios.map((s) => s.name) ?? [];
  const names = SCENARIOS.filter((name) => ["baseline", "none"].includes(name) || available.includes(name));
  select?.replaceChildren(...names.map((name) => new Option(texts.scenarios[name], name)));
  if (select) select.value = names.includes(scenario) ? scenario : "baseline";
}

function render(): void {
  const texts = td();
  const prices = components.value && readPrices(components.value.data);
  $("simulator-content")?.toggleAttribute("hidden", !prices);
  $("simulator-empty")?.toggleAttribute("hidden", !!prices);
  setText("simulator-empty", components.error ? texts.unavailable : texts.loading);
  if (!prices) {
    setHeading("simulator", texts.screens.simulator);
    return;
  }
  renderControls(prices);
  const result = compute(prices);
  setHeading("simulator", texts.simulatorTitle(formatPercent(result.end), result.year), texts.simulatorSub(monthName(shift(prices.last, 1))));
  setText("simulator-chart-title", texts.simulatorChart);
  setText("simulator-limits", texts.simulatorLimits);
  legend($("simulator-legend"), texts.headline);
  if (result.chart.reference?.length) $("simulator-legend")?.append(el("span", "key key--ecb", texts.ecbPath));

  const { months, totals } = result.chart;
  const read = (i: number | null) => {
    const k = i ?? months.length - 1;
    const part = (n: number) => formatNumber(months[k].parts[n], 1, true);
    setText("simulator-readout", texts.breakdownReadout(formatFullPeriod(months[k].period, true), formatPercent(totals[k]), part(0), part(1)));
  };
  read(null);

  const tile = (value: string, text: string) => el("div", "", el("b", "", value), el("span", "soft", text));
  const tiles = [tile(formatPercent(result.average), texts.average(result.year))];
  if (result.ecb !== undefined) {
    // Écart entre les deux chiffres affichés : 2,6 et 3,1 donnent −0,5.
    const gap = Math.round(result.average * 10) / 10 - Math.round(result.ecb * 10) / 10;
    tiles.push(
      tile(formatPercent(result.ecb), ecbText(result.year)),
      tile(texts.points(formatNumber(gap, 1, true)), texts.versusEcb(gap)),
    );
  }
  $("simulator-tiles")?.replaceChildren(...tiles);
  // En dernier : la courbe prend la hauteur qui reste.
  const node = $("simulator-chart");
  if (!node || !isShown("simulator")) return;
  const width = node.clientWidth || 700;
  node.replaceChildren();
  node.replaceChildren(renderStacked(result.chart, width, Math.max(260, node.clientHeight), read));
}

export async function simulatorPng(): Promise<Uint8Array | null> {
  const prices = components.value && readPrices(components.value.data);
  if (!prices) return null;
  const texts = td();
  const result = compute(prices);
  const percentOf = (part: Part) => formatPercent(paces[part], decimalsOf(part), true);
  return renderSimulatorImage({
    title: texts.simulatorTitle(formatPercent(result.end), result.year),
    assumptions: PARTS.map((part, k) => `${texts.parts[k]} ${percentOf(part)}`).join(", "),
    comparison: [
      `${texts.average(result.year)} : ${formatPercent(result.average)}`,
      result.ecb === undefined ? "" : `${ecbText(result.year)} : ${formatPercent(result.ecb)}`,
    ]
      .filter(Boolean)
      .join(" ; ")
      .replace(/^./, (first) => first.toUpperCase()),
    chart: result.chart,
    parts: texts.parts,
    line: texts.headline,
    ecb: result.chart.reference?.length ? texts.ecbPath : "",
    source: texts.simulatorSource,
  });
}

function change(next: Paces): void {
  paces = next;
  keep("glaux.simulator", JSON.stringify(paces));
  render();
}

export async function loadSimulator(): Promise<void> {
  render();
  published = await invoke<Observation[]>("get_history", { id: "hicp", months: 60, until: null }).catch(() => []);
  void outlook.load(render);
  await components.load(render);
}

export function resizeSimulator(): void {
  render();
}

export function setupSimulator(getDashboard: () => DashboardView | null): void {
  dashboard = getDashboard;
  $("simulator-paces")?.append(
    ...PARTS.map((part, k) => {
      const [min, max, step] = RANGES[part];
      const input = el("input");
      Object.assign(input, { type: "range", id: `simulator-${part}`, min: String(min), max: String(max), step: String(step) });
      const [name, value] = [el("span", "key"), el("output")];
      name.id = `simulator-${part}-name`;
      name.style.setProperty("--key", `var(--${COLOR_NAMES[k]})`);
      value.id = `simulator-${part}-value`;
      input.addEventListener("input", () => change({ ...paces, [part]: Number(input.value) }));
      return el("label", "pace", el("span", "pace__head", name, value), input);
    }),
  );
  $("simulator-presets")?.append(
    ...Object.keys(PRESETS).map((name) => {
      const button = el("button", "choice");
      button.type = "button";
      button.dataset.value = name;
      return button;
    }),
  );
  $("simulator-presets")?.addEventListener("click", (event) => {
    const name = (event.target as Element | null)?.closest<HTMLElement>("button")?.dataset.value;
    const prices = components.value && readPrices(components.value.data);
    if (name && prices) change({ ...presetPaces(name, prices) });
  });
  $("simulator-ecb")?.addEventListener("change", (event) => {
    scenario = (event.target as HTMLSelectElement).value;
    keep("glaux.simulator.ecb", scenario);
    render();
  });
}
