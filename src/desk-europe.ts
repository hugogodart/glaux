// Écran « Carte d'Europe » : 6 indicateurs d'Eurostat pour les 27 pays de l'Union, date par date
// depuis 2001, et la courbe du pays choisi. Données : timeline.rs (25 ans) et europe.rs (10 ans,
// plus légères : montrées en attendant ; solde public). Fond de carte : Natural Earth (domaine
// public), projeté une fois pour toutes dans europe-shapes.json.

import { invoke } from "@tauri-apps/api/core";

import { COLORS, renderDetailChart, type ChartSeries } from "./chart";
import { renderEuropeImage } from "./desk-export";
import { isShown, setHeading } from "./desk-heading";
import { europe, timeline } from "./desk-source";
import { $, el, keep, load, setText, svg } from "./dom";
import { THUMB, eventPins } from "./events";
import { formatFullPeriod, formatNumber, formatPercent, parsePeriod } from "./format";
import { locale } from "./i18n";
import { td } from "./i18n-desk";
import type { Display } from "./indicators";
import { choosePlace, fromEurostat, place, toEurostat } from "./place";
import { FIRST, monthOf, periodOf } from "./timeline";
import type { Observation, TimelineLine } from "./types";

type Shapes = { w: number; h: number; eu: Record<string, string>; c: Record<string, [number, number]>; others: string };

/** Du bas vers le haut : bleu, neutre, orange. Seuils ronds, les mêmes à toutes les dates : une
    couleur veut toujours dire la même chose quand on déplace le curseur, crises comprises. */
const SCALE = ["#3b78c4", "#8db3de", "#c6ccd1", "#efb694", "#dd6c3c", "#9c3512"];
const [LOW, HIGH] = [SCALE.slice(1), SCALE.slice(1).reverse()];

type Indicator = { bounds: number[]; colors: string[]; decimals: number; euro?: string };

const INDICATORS: Record<string, Indicator> = {
  hicp: { bounds: [0, 1, 3, 5, 10], colors: SCALE, decimals: 1, euro: "hicp" },
  unemployment: { bounds: [4, 6, 8, 12], colors: LOW, decimals: 1, euro: "unemployment" },
  gdp_yoy: { bounds: [-3, 0, 1.5, 3], colors: HIGH, decimals: 1, euro: "gdp_yoy" },
  yield: { bounds: [0, 1, 3, 5, 7], colors: SCALE, decimals: 1 },
  debt: { bounds: [40, 60, 90, 120], colors: LOW, decimals: 0 },
  deficit: { bounds: [-5, -3, -1, 1], colors: HIGH, decimals: 1 },
};

/** Trop petits pour un chiffre sur la carte : il est dans la liste. */
const NO_LABEL = ["LU", "MT", "CY", "SI", "BE", "NL", "DK", "HR", "EE", "EL"];
const LABEL_SHIFT: Record<string, [number, number]> = { IT: [-18, -22], SE: [-9, 0], PT: [-5, 0] };
/** 25 ans en une centaine d'images au plus, une toutes les 100 ms. */
const FRAME_MS = 100;
const FRAMES = 100;

let shapes: Shapes | null = null;
let indicator = Object.keys(INDICATORS).find((id) => id === load("glaux.europe.indicator")) ?? "hicp";
let country = "FR";
/** Mois affiché (timeline.ts) ; null : le dernier. Gardé d'un indicateur à l'autre. */
let at: number | null = null;
let timer = 0;
let chartRequest = 0;

type Points = [string, number][];

/** Une ligne de timeline.rs, remise en (période, valeur). */
function pointsOf(line: TimelineLine): Points {
  const quarterly = line.from.includes("Q");
  const from = monthOf(line.from);
  const name = (month: number) => (quarterly ? `${Math.floor(month / 12)}-Q${(month % 12) / 3 + 1}` : periodOf(month));
  return line.values.flatMap((value, k) => {
    const month = from + k * (quarterly ? 3 : 1);
    return value === null || month < FIRST ? [] : [[name(month), value] as [string, number]];
  });
}

/** 25 ans quand ils sont là, complétés par des chiffres plus récents s'il y en a. */
function gather(): Record<string, Points> {
  const short = (europe.value?.data[indicator] ?? {}) as Record<string, Points>;
  const long = timeline.value?.data.countries[indicator];
  if (!long) return short;
  return Object.fromEntries(
    Object.entries(long).map(([code, line]) => {
      const points = pointsOf(line);
      const end = points[points.length - 1]?.[0] ?? "";
      return [code, [...points, ...(short[code] ?? []).filter(([period]) => period > end)]];
    }),
  );
}

let table: { from: unknown[]; values: Record<string, Points>; dates: string[] } | null = null;

/** Chiffres et dates de l'indicateur, recalculés seulement quand les données changent. */
function current(): { values: Record<string, Points>; dates: string[] } {
  const from = [indicator, europe.value, timeline.value];
  if (table && from.every((part, k) => part === table?.from[k])) return table;
  const values = gather();
  // Dates où au moins 20 pays ont un chiffre.
  const count = new Map<string, number>();
  for (const points of Object.values(values)) for (const [period] of points) count.set(period, (count.get(period) ?? 0) + 1);
  table = { from, values, dates: [...count].filter(([, n]) => n >= 20).map(([period]) => period).sort() };
  return table;
}

const values = () => current().values;
const periods = () => current().dates;

/** Rang de la date affichée : la dernière au plus tard au mois choisi. */
function shownIndex(): number {
  const dates = periods();
  if (at === null) return dates.length - 1;
  const month = at;
  return Math.max(0, dates.filter((period) => monthOf(period) <= month).length - 1);
}

function valuesAt(period: string): Map<string, number> {
  return new Map(Object.entries(values()).flatMap(([code, points]) => {
    const point = points.find(([p]) => p === period);
    return point ? [[code, point[1]] as [string, number]] : [];
  }));
}

function classOf(value: number): number {
  const { bounds } = INDICATORS[indicator];
  const i = bounds.findIndex((bound) => value < bound);
  return i < 0 ? bounds.length : i;
}

const text = (value: number) => formatPercent(value, INDICATORS[indicator].decimals);
const short = (value: number) => formatNumber(value, INDICATORS[indicator].decimals);

function legendTexts(): string[] {
  const { bounds } = INDICATORS[indicator];
  const number = (v: number) => formatNumber(v, v % 1 ? 1 : 0);
  return [
    td().under(number(bounds[0])),
    ...bounds.slice(1).map((bound, k) => td().between(number(bounds[k]), number(bound))),
    td().over(number(bounds[bounds.length - 1])),
  ];
}

/** « En novembre 2026 », « Au T3 2026 ». */
function whenText(period: string): string {
  if (period.includes("Q")) return `${locale() === "fr-FR" ? "Au" : "In"} ${formatFullPeriod(period, true)}`;
  const date = parsePeriod(period);
  const name = date ? new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(date) : period;
  return `${locale() === "fr-FR" ? "En" : "In"} ${name}`;
}

function titleOf(period: string, ranked: [string, number][]): string {
  const say = ([code, value]: [string, number]) => `${text(value)} ${td().inCountry(code, td().countries[code] ?? code)}`;
  return td().europeTitle[indicator](whenText(period), say(ranked[ranked.length - 1]), say(ranked[0]));
}

function drawMap(): void {
  const map = $("europe-map");
  if (!map || !shapes || map.childElementCount > 0) return;
  map.setAttribute("viewBox", `40 0 ${shapes.w - 40} ${shapes.h - 40}`);
  map.append(svg("path", { d: shapes.others, class: "europe__others" }));
  for (const [code, d] of Object.entries(shapes.eu)) map.append(svg("path", { d, class: "europe__country", "data-code": code }));
  for (const code of Object.keys(shapes.eu)) {
    if (NO_LABEL.includes(code)) continue;
    const [x, y] = shapes.c[code];
    const [dx, dy] = LABEL_SHIFT[code] ?? [0, 0];
    map.append(svg("text", { x: x + dx, y: y + dy + 4, "data-label": code }));
  }
}

function render(): void {
  const texts = td();
  const dates = periods();
  const ready = shapes !== null && dates.length > 0;
  $("europe-content")?.toggleAttribute("hidden", !ready);
  $("europe-empty")?.toggleAttribute("hidden", ready);
  setText("europe-empty", europe.error || timeline.error ? texts.unavailable : texts.timeLoading);
  renderIndicators();
  if (!ready) {
    setHeading("europe", texts.screens.europe);
    return;
  }
  drawMap();
  const index = shownIndex();
  const period = dates[index];
  const now = valuesAt(period);
  const ranked = [...now].sort((a, b) => b[1] - a[1]);
  const { colors } = INDICATORS[indicator];
  if (!now.has(country)) country = now.has("FR") ? "FR" : ranked[0][0];
  setHeading("europe", titleOf(period, ranked), texts.europeNote[indicator] ?? "");

  $("europe-map")?.setAttribute("aria-label", texts.mapAria);
  document.querySelectorAll<SVGPathElement>("#europe-map .europe__country").forEach((path) => {
    const code = path.dataset.code ?? "";
    const value = now.get(code);
    path.style.fill = value === undefined ? "" : colors[classOf(value)];
    path.classList.toggle("is-selected", code === country);
    path.setAttribute("data-tooltip", `${texts.countries[code]} : ${value === undefined ? "—" : text(value)}`);
  });
  document.querySelectorAll<SVGTextElement>("#europe-map text").forEach((label) => {
    const value = now.get(label.dataset.label ?? "");
    label.textContent = value === undefined ? "" : short(value);
    label.style.fill = value !== undefined && [SCALE[0], SCALE[5]].includes(colors[classOf(value)]) ? "#ffffff" : "#15181b";
  });
  $("europe-list")?.replaceChildren(
    ...ranked.map(([code, value]) => {
      const name = el("span", "key", texts.countries[code] ?? code);
      name.style.setProperty("--key", colors[classOf(value)]);
      const item = el("button", code === country ? "is-selected" : "", name, el("span", "", short(value)));
      item.type = "button";
      item.dataset.code = code;
      item.setAttribute("aria-pressed", String(code === country));
      return el("li", "", item);
    }),
  );
  $("europe-legend")?.replaceChildren(
    ...legendTexts().map((name, k) => {
      const key = el("span", "", name);
      key.style.setProperty("--key", colors[k]);
      return key;
    }),
  );
  const slider = $("europe-date") as HTMLInputElement | null;
  if (slider) {
    slider.max = String(dates.length - 1);
    slider.value = String(index);
    slider.setAttribute("aria-label", texts.dateLabel);
    slider.setAttribute("aria-valuetext", formatFullPeriod(period, true));
  }
  setText("europe-when", formatFullPeriod(period, true));
  setText("europe-play", timer ? texts.pause : texts.replay);
  drawPins(dates);
}

function renderIndicators(): void {
  document.querySelectorAll<HTMLButtonElement>("#europe-indicators button").forEach((button) => {
    button.textContent = td().europe[button.dataset.value ?? ""];
    const active = button.dataset.value === indicator;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

let pinned = "";

/** Lehman, Covid… au-dessus du curseur ; redessinés si la largeur, les dates ou la langue changent. */
function drawPins(dates: string[]): void {
  const node = $("europe-pins");
  const [first, last] = [monthOf(dates[0]), monthOf(dates[dates.length - 1])];
  const width = node?.clientWidth || 480;
  const key = [width, first, last, locale()].join();
  if (!node || key === pinned) return;
  pinned = key;
  const x = (month: number) => THUMB + ((month - first) / Math.max(1, last - first)) * (width - 2 * THUMB);
  const name = (month: number) => formatFullPeriod(periodOf(month), true);
  node.setAttribute("viewBox", `0 0 ${width} 22`);
  node.replaceChildren(...eventPins(22, x, name).filter((pin) => Number(pin.dataset.month) >= first));
}

/** Tout l'historique. */
const MONTHS = 1200;

function displayOf(): Display {
  const { decimals } = INDICATORS[indicator];
  return { label: "", hint: "", explanation: "", kind: "rate", decimals, monthly: true };
}

async function renderChart(): Promise<void> {
  const node = $("europe-chart");
  const own = values()[country];
  if (!node || !own || !isShown("europe")) return;
  const request = ++chartRequest;
  const euroId = INDICATORS[indicator].euro;
  const until = own[own.length - 1][0];
  const euro: Observation[] = euroId
    ? await invoke<Observation[]>("get_history", { id: euroId, months: MONTHS, until }).catch(() => [])
    : indicator === "yield" && timeline.value
      ? pointsOf(timeline.value.data.euro_yield).map(([date, value]) => ({ date, value }))
      : [];
  if (request !== chartRequest) return;
  const series: ChartSeries[] = [{ points: own.map(([date, value]) => ({ date, value })), color: COLORS.accent }];
  if (euro.length > 1) series.unshift({ points: euro.filter((o) => o.date >= own[0][0]), color: COLORS.gris, dashed: true });
  const texts = td();
  const name = texts.countries[country] ?? country;
  setText("europe-chart-title", name);
  const idle = euro.length > 1 ? texts.euroDashed : "";
  setText("europe-readout", idle);
  const onHover = (date: string | null, hovered: (number | null)[]) => {
    const value = hovered[series.length - 1];
    const other = series.length > 1 ? hovered[0] : null;
    if (!date || typeof value !== "number") return setText("europe-readout", idle);
    const compared = typeof other === "number" ? ` (${idle.split(" ").slice(0, 2).join(" ")} ${text(other)})` : "";
    setText("europe-readout", `${formatFullPeriod(date, true)} : ${text(value)}${compared}`);
  };
  node.replaceChildren(renderDetailChart(series, displayOf(), MONTHS, node.clientWidth || 400, Math.max(150, node.clientHeight), onHover));
}

function stop(): void {
  window.clearInterval(timer);
  timer = 0;
}

function play(): void {
  if (timer) {
    stop();
    render();
    return;
  }
  const dates = periods();
  const last = dates.length - 1;
  let index = shownIndex() >= last ? 0 : shownIndex();
  const step = Math.max(1, Math.ceil(last / FRAMES));
  const show = () => (at = index >= last ? null : monthOf(dates[index]));
  show();
  timer = window.setInterval(() => {
    if (!isShown("europe")) return stop();
    index = Math.min(last, index + step);
    show();
    if (index === last) stop();
    render();
  }, FRAME_MS);
  render();
}

export async function europePng(): Promise<Uint8Array | null> {
  const dates = periods();
  if (!shapes || dates.length === 0) return null;
  const period = dates[shownIndex()];
  const now = valuesAt(period);
  const { colors } = INDICATORS[indicator];
  const ranked = [...now].sort((a, b) => b[1] - a[1]);
  return renderEuropeImage({
    title: titleOf(period, ranked),
    note: td().europeNote[indicator] ?? "",
    shapes,
    fill: new Map([...now].map(([code, value]) => [code, colors[classOf(value)]])),
    rows: ranked.map(([code, value]) => ({ name: td().countries[code] ?? code, value: short(value), color: colors[classOf(value)] })),
    legend: legendTexts().map((name, k) => ({ name, color: colors[k] })),
    source: td().europeSource,
  });
}

export async function loadEurope(): Promise<void> {
  // Pays choisi sur un autre écran ; la zone euro n'est pas un pays de la carte.
  const chosen = place();
  if (chosen) country = toEurostat(chosen);
  render();
  shapes ??= (await import("./europe-shapes.json")).default as unknown as Shapes;
  const show = () => {
    render();
    void renderChart();
  };
  await Promise.all([europe.load(show), timeline.load(show)]);
}

/** Carte d'un mois passé, demandée par « Remonter le temps ». */
export function showEuropeAt(month: number): void {
  stop();
  at = month;
}

export function resizeEurope(): void {
  if (periods().length > 0) drawPins(periods());
  void renderChart();
}

export function setupEurope(): void {
  $("europe-indicators")?.append(
    ...Object.keys(INDICATORS).map((id) => {
      const button = el("button");
      button.type = "button";
      button.dataset.value = id;
      return button;
    }),
  );
  const pick = (event: Event) => {
    const code = (event.target as Element | null)?.closest<HTMLElement | SVGElement>("[data-code]")?.dataset.code;
    if (!code || !values()[code]) return;
    country = code;
    choosePlace(fromEurostat(code));
    render();
    void renderChart();
  };
  $("europe-map")?.addEventListener("click", pick);
  $("europe-list")?.addEventListener("click", pick);
  $("europe-indicators")?.addEventListener("click", (event) => {
    const id = (event.target as Element | null)?.closest<HTMLElement>("button")?.dataset.value;
    if (!id || id === indicator) return;
    stop();
    indicator = id;
    keep("glaux.europe.indicator", id);
    render();
    void renderChart();
  });
  $("europe-date")?.addEventListener("input", (event) => {
    stop();
    const dates = periods();
    const index = Number((event.target as HTMLInputElement).value);
    at = index >= dates.length - 1 ? null : monthOf(dates[index]);
    render();
  });
  $("europe-pins")?.addEventListener("click", (event) => {
    const month = Number((event.target as Element | null)?.closest<SVGElement>("[data-month]")?.dataset.month);
    if (!Number.isFinite(month)) return;
    stop();
    at = month;
    render();
  });
  $("europe-play")?.addEventListener("click", play);
}
