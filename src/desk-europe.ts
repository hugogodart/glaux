// Écran « Carte d'Europe » : 5 indicateurs d'Eurostat pour les 27 pays de l'Union, date par date
// sur 10 ans, et la courbe du pays choisi. Données : europe.rs. Fond de carte : Natural Earth
// (domaine public), projeté une fois pour toutes dans europe-shapes.json.

import { invoke } from "@tauri-apps/api/core";

import { COLORS, renderDetailChart, type ChartSeries } from "./chart";
import { renderEuropeImage } from "./desk-export";
import { isShown, setHeading } from "./desk-heading";
import { europe } from "./desk-source";
import { $, el, keep, load, setText, svg } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent, parsePeriod } from "./format";
import { locale } from "./i18n";
import { td } from "./i18n-desk";
import type { Display } from "./indicators";
import type { Observation } from "./types";

type Shapes = { w: number; h: number; eu: Record<string, string>; c: Record<string, [number, number]>; others: string };

/** Du bas vers le haut : bleu, neutre, orange. Seuils ronds, les mêmes à toutes les dates : une
    couleur veut toujours dire la même chose quand on déplace le curseur. */
const SCALE = ["#3b78c4", "#8db3de", "#c6ccd1", "#efb694", "#dd6c3c", "#9c3512"];
const [LOW, HIGH] = [SCALE.slice(1), SCALE.slice(1).reverse()];

type Indicator = { bounds: number[]; colors: string[]; decimals: number; euro?: string };

const INDICATORS: Record<string, Indicator> = {
  hicp: { bounds: [0, 1, 3, 5, 10], colors: SCALE, decimals: 1, euro: "hicp" },
  unemployment: { bounds: [4, 5.5, 7, 8.5], colors: LOW, decimals: 1, euro: "unemployment" },
  gdp_yoy: { bounds: [0, 1, 2, 3], colors: HIGH, decimals: 1, euro: "gdp_yoy" },
  debt: { bounds: [40, 60, 90, 120], colors: LOW, decimals: 0 },
  deficit: { bounds: [-5, -3, -1, 1], colors: HIGH, decimals: 1 },
};

/** Trop petits pour un chiffre sur la carte : il est dans la liste. */
const NO_LABEL = ["LU", "MT", "CY", "SI", "BE", "NL", "DK", "HR", "EE", "EL"];
const LABEL_SHIFT: Record<string, [number, number]> = { IT: [-18, -22], SE: [-9, 0], PT: [-5, 0] };
/** Un chiffre sur 10 ans en 50 images, une toutes les 120 ms. */
const FRAME_MS = 120;
const FRAMES = 50;

let shapes: Shapes | null = null;
let indicator = Object.keys(INDICATORS).find((id) => id === load("glaux.europe.indicator")) ?? "hicp";
let country = load("glaux.europe.country") ?? "FR";
/** Rang de la date affichée ; -1 : la dernière. */
let at = -1;
let timer = 0;
let chartRequest = 0;

const values = () => europe.value?.data[indicator] ?? {};

/** Dates où au moins 20 pays ont un chiffre. */
function periods(): string[] {
  const count = new Map<string, number>();
  for (const points of Object.values(values())) for (const [period] of points) count.set(period, (count.get(period) ?? 0) + 1);
  return [...count].filter(([, n]) => n >= 20).map(([period]) => period).sort();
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
  setText("europe-empty", europe.error ? texts.unavailable : texts.loading);
  if (!ready) {
    setHeading("europe", texts.screens.europe);
    return;
  }
  drawMap();
  const place = at < 0 || at >= dates.length ? dates.length - 1 : at;
  const period = dates[place];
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
    slider.value = String(place);
    slider.setAttribute("aria-label", texts.dateLabel);
    slider.setAttribute("aria-valuetext", formatFullPeriod(period, true));
  }
  setText("europe-when", formatFullPeriod(period, true));
  setText("europe-play", timer ? texts.pause : texts.replay);
  document.querySelectorAll<HTMLButtonElement>("#europe-indicators button").forEach((button) => {
    button.textContent = texts.europe[button.dataset.value ?? ""];
    const active = button.dataset.value === indicator;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

const MONTHS = 131;

function displayOf(): Display {
  const { decimals } = INDICATORS[indicator];
  return { label: "", hint: "", explanation: "", kind: "rate", decimals, monthly: true };
}

async function renderChart(): Promise<void> {
  const node = $("europe-chart");
  const own = values()[country];
  if (!node || !own || !isShown("europe")) return;
  const current = ++chartRequest;
  const euroId = INDICATORS[indicator].euro;
  const months = own[0][0].includes("Q") ? 126 : MONTHS;
  const until = own[own.length - 1][0];
  const euro = euroId ? await invoke<Observation[]>("get_history", { id: euroId, months, until }).catch(() => []) : [];
  if (current !== chartRequest) return;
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
  node.replaceChildren(renderDetailChart(series, displayOf(), months, node.clientWidth || 400, Math.max(150, node.clientHeight), onHover));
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
  const last = periods().length - 1;
  if (at < 0 || at >= last) at = 0;
  const step = Math.max(1, Math.ceil(last / FRAMES));
  timer = window.setInterval(() => {
    if (!isShown("europe")) return stop();
    at = Math.min(last, at + step);
    if (at === last) stop();
    render();
  }, FRAME_MS);
  render();
}

export async function europePng(): Promise<Uint8Array | null> {
  const dates = periods();
  if (!shapes || dates.length === 0) return null;
  const period = dates[at < 0 ? dates.length - 1 : Math.min(at, dates.length - 1)];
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
  render();
  shapes ??= (await import("./europe-shapes.json")).default as unknown as Shapes;
  await europe.load(() => {
    render();
    void renderChart();
  });
}

export function resizeEurope(): void {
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
    keep("glaux.europe.country", code);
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
    at = -1;
    keep("glaux.europe.indicator", id);
    render();
    void renderChart();
  });
  $("europe-date")?.addEventListener("input", (event) => {
    stop();
    at = Number((event.target as HTMLInputElement).value);
    render();
  });
  $("europe-play")?.addEventListener("click", play);
}
