// Écran « Remonter le temps » (v3.0) : la zone euro et la carte des 27 pays à n'importe quel mois
// depuis 2001, ce que la BCE prévoyait alors et ce qui s'est passé, puis les épisodes passés qui
// ressemblent le plus à ce mois-là. Calculs : timeline.ts ; données par pays : timeline.rs.

import { invoke } from "@tauri-apps/api/core";

import { COLORS, linePath, renderDetailChart, screenColor, type ChartSeries } from "./chart";
import { renderEpisodesImage, renderPastImage, type BarBox, type YearBar } from "./desk-export";
import { isShown, setHeading } from "./desk-heading";
import { timeline } from "./desk-source";
import { $, el, keep, load, setText, svg } from "./dom";
import { formatNumber, formatPercent } from "./format";
import { locale } from "./i18n";
import { td } from "./i18n-desk";
import type { Display } from "./indicators";
import {
  CLOSE, FAR, FIRST, FORECASTS, MEASURES, Comparison, Forecasts, measure, monthOf, monthly, periodOf,
  type Episode, type Forecasted, type Measure, type Monthly, type Series,
} from "./timeline";
import type { Observation, TimelineLine } from "./types";

type Shapes = { w: number; h: number; eu: Record<string, string>; c: Record<string, [number, number]>; others: string };

/** Mêmes teintes que la carte d'Europe ; ici, les seuils couvrent 25 ans, crises comprises. */
const SCALE = ["#3b78c4", "#8db3de", "#c6ccd1", "#efb694", "#dd6c3c", "#9c3512"];
const [LOW, HIGH] = [SCALE.slice(1), SCALE.slice(1).reverse()];
const MAPS: Record<string, { bounds: number[]; colors: string[]; decimals: number }> = {
  hicp: { bounds: [0, 1, 3, 5, 10], colors: SCALE, decimals: 1 },
  unemployment: { bounds: [5, 7.5, 10, 15], colors: LOW, decimals: 1 },
  gdp_yoy: { bounds: [-3, 0, 1.5, 3], colors: HIGH, decimals: 1 },
  yield: { bounds: [0, 1, 3, 5, 7], colors: SCALE, decimals: 1 },
  debt: { bounds: [40, 60, 90, 120], colors: LOW, decimals: 0 },
};
const NO_LABEL = ["LU", "MT", "CY", "SI", "BE", "NL", "DK", "HR", "EE", "EL"];
const LABEL_SHIFT: Record<string, [number, number]> = { IT: [-18, -22], SE: [-9, 0], PT: [-5, 0] };

/** Repères de la barre de temps ; leurs textes sont dans i18n-desk.ts. */
const EVENTS: [string, string][] = [
  ["euro", "2002-01"], ["lehman", "2008-09"], ["greece", "2010-05"], ["draghi", "2012-07"],
  ["negative", "2014-06"], ["covid", "2020-03"], ["ukraine", "2022-02"],
];

/** Séries de Glaux utilisées (get_history). */
const HISTORIES: [keyof Series | "gdp", string, "month" | "quarter" | "rate"][] = [
  ["hicp", "hicp", "month"], ["core", "core_inflation", "month"], ["energy", "energy_inflation", "month"],
  ["esi", "esi", "month"], ["unemployment", "unemployment", "month"], ["industry", "industry", "month"],
  ["deposit", "deposit_rate", "rate"], ["gdp", "gdp_yoy", "quarter"],
];

/** Couleur de chaque épisode : tableau, courbes et image. */
const EPISODE_COLORS = [COLORS.energie, COLORS.services, COLORS.biens];
const FOLLOWED = ["hicp", "unemployment", "deposit", "esi"] as const;
type Followed = (typeof FOLLOWED)[number];
/** Ce qui a précédé et suivi, en mois. */
const [BEFORE, AFTER] = [12, 24];
const FRAME_MS = 80;

let shapes: Shapes | null = null;
let series: (Series & { gdp: Monthly }) | null = null;
let comparison: Comparison | null = null;
let forecasts = new Forecasts();
let failed = false;
/** Dernier mois d'inflation connu, et mois affiché. */
let last = 0;
let at = 0;
let timer = 0;
let rateNow: number | undefined;
/** Vue affichée : les épisodes proches, ou la carte et les prévisions. */
const VIEWS = ["episodes", "travel"] as const;
let view: (typeof VIEWS)[number] = "episodes";
let builtFrom: unknown = null;
let indicator = Object.keys(MAPS).find((id) => id === load("glaux.time.indicator")) ?? "hicp";
let forecasted: Forecasted = FORECASTS.find((id) => id === load("glaux.time.forecast")) ?? "hicp";
let followed: Followed = FOLLOWED.find((id) => id === load("glaux.time.followed")) ?? "hicp";

// ---------- Textes ----------

/** « juin 2008 », « June 2008 ». */
function monthName(month: number): string {
  const date = new Date(Math.floor(month / 12), month % 12, 1);
  return new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(date);
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function shortMonth(month: number): string {
  const date = new Date(Math.floor(month / 12), month % 12, 1);
  return new Intl.DateTimeFormat(locale(), { month: "short", year: "numeric" }).format(date);
}

function measureText(id: Measure, value: number | undefined): string {
  if (value === undefined) return "—";
  if (id === "esi") return formatNumber(value, 1);
  if (id === "deposit") return formatPercent(value, 2);
  if (id === "deposit_change") return formatNumber(value, 2, true);
  if (id === "slope" || id === "unemployment_change") return formatNumber(value, 1, true);
  return formatPercent(value, 1);
}

function followedText(value: number): string {
  return followed === "esi" ? formatNumber(value, 1) : formatPercent(value, followed === "deposit" ? 2 : 1);
}

// ---------- Données ----------

/** Valeur d'un pays un mois donné. En bout de série seulement, le dernier chiffre vaut 8 mois : la
    dette et le PIB sortent plus tard que l'inflation. */
function lineAt(line: TimelineLine | undefined, month: number): number | undefined {
  if (!line) return undefined;
  const step = line.from.includes("Q") ? 3 : 1;
  const index = Math.floor((month - monthOf(line.from)) / step);
  const end = line.values.length - 1;
  if (index > end) return (index - end) * step <= 8 ? (line.values[end] ?? undefined) : undefined;
  return line.values[index] ?? undefined;
}

function points(line: TimelineLine): Observation[] {
  const from = monthOf(line.from);
  return line.values.flatMap((value, k) => (value === null ? [] : [{ date: periodOf(from + k), value }]));
}

/** Assemble les historiques de Glaux et le taux à 10 ans de la zone euro ; une fois par version. */
async function build(): Promise<void> {
  const data = timeline.value;
  if (!data || builtFrom === data) return;
  const lists = await Promise.all(
    HISTORIES.map(([, id]) => invoke<Observation[]>("get_history", { id, months: 1200, until: null })),
  );
  const own = Object.fromEntries(HISTORIES.map(([name, , kind], k) => [name, monthly(lists[k], kind)]));
  series = { ...own, yield: monthly(points(data.data.euro_yield)) } as Series & { gdp: Monthly };
  const atEnd = at === 0 || at === last;
  last = Math.max(...series.hicp.keys());
  // Taux directeur : inchangé depuis la dernière décision connue.
  const rate = lists[HISTORIES.findIndex(([name]) => name === "deposit")].slice(-1)[0];
  rateNow = rate?.value;
  if (rate) for (let month = monthOf(rate.date) + 1; month <= last; month++) series.deposit.set(month, rate.value);
  comparison = new Comparison(series, last);
  forecasts = new Forecasts(data.data.editions);
  if (atEnd) at = last;
  builtFrom = data;
}

const countryLine = (code: string) => timeline.value?.data.countries[indicator]?.[code];

function classOf(value: number): number {
  const { bounds } = MAPS[indicator];
  const i = bounds.findIndex((bound) => value < bound);
  return i < 0 ? bounds.length : i;
}

function legendTexts(): string[] {
  const { bounds } = MAPS[indicator];
  const number = (v: number) => formatNumber(v, v % 1 ? 1 : 0);
  return [
    td().under(number(bounds[0])),
    ...bounds.slice(1).map((bound, k) => td().between(number(bounds[k]), number(bound))),
    td().over(number(bounds[bounds.length - 1])),
  ];
}

/** Prévisions parues à la date affichée ; pour le dernier mois, les plus récentes. */
const currentEdition = () => forecasts.at(at === last ? Infinity : at);

// ---------- Titre et chiffres du mois ----------

function travelHeading(): { title: string; sub: string } {
  const texts = td();
  const edition = currentEdition();
  const next = edition && forecasts.nextYear(edition, forecasted);
  const sub = at < last ? texts.timeSubThen(monthName(at)) : texts.timeSub;
  if (!edition || !next) return { title: capital(monthName(at)), sub };
  const expected = formatPercent(next.expected, 1);
  const title =
    next.actual === undefined
      ? texts.timeExpects[forecasted](next.year, expected)
      : texts.timeThen[forecasted](monthName(monthOf(edition.edition)), next.year, expected, formatPercent(next.actual, 1));
  return { title, sub };
}

function episodesHeading(): { title: string; sub: string } {
  const texts = td();
  const [closest] = comparison?.nearest(at, 1) ?? [];
  if (!closest) return { title: capital(monthName(at)), sub: texts.timeTooEarly };
  const unseen = closest.distance > FAR;
  const weak = unseen ? [] : fragile(closest).map((id) => texts.timeWithout[id]);
  const verdict = unseen ? texts.timeNone : weak.length === 0 ? texts.timeSolid : texts.timeFragile(weak);
  return {
    title: unseen ? texts.timeUnseen(monthName(at)) : texts.timeNow(monthName(at), monthName(closest.month)),
    sub: `${texts.timePastSub(at - 18 - FIRST + 1)} ${verdict}`,
  };
}

const heading = () => (view === "episodes" ? episodesHeading() : travelHeading());

function figures(month: number): [string, string, string][] {
  const texts = td().timeFigures;
  if (!series) return [];
  const own = series;
  const gdp = (m: number) => own.gdp.get(m) ?? own.gdp.get(m - 1) ?? own.gdp.get(m - 2) ?? own.gdp.get(m - 3);
  const text = (v: number | undefined, decimals = 1) => (v === undefined ? "—" : formatPercent(v, decimals));
  const read: [string, (m: number) => string][] = [
    [texts[0], (m) => text(measure(own, "hicp", m))],
    [texts[1], (m) => text(measure(own, "unemployment", m))],
    [texts[2], (m) => text(gdp(m))],
    [texts[3], (m) => text(measure(own, "deposit", m), 2)],
    [texts[4], (m) => text(own.yield.get(m) ?? own.yield.get(m - 1))],
  ];
  // Taux de la BCE : une décision du mois en cours compte déjà.
  return read.map(([name, value], k) => [name, value(month), k === 3 && rateNow !== undefined ? text(rateNow, 2) : value(last)]);
}

function renderFigures(): void {
  $("time-figures")?.replaceChildren(
    ...figures(at).map(([name, value, now]) =>
      el("div", "", el("span", "soft", name), el("b", "", value), el("span", "soft", at < last ? td().timeToday(now) : "")),
    ),
  );
}

// ---------- Carte ----------

function drawMap(): void {
  const map = $("time-map");
  if (!map || !shapes || map.childElementCount > 0) return;
  map.setAttribute("viewBox", `40 0 ${shapes.w - 40} ${shapes.h - 40}`);
  map.append(svg("path", { d: shapes.others, class: "europe__others" }));
  for (const [code, d] of Object.entries(shapes.eu)) map.append(svg("path", { d, class: "europe__country time__country", "data-code": code }));
  for (const code of Object.keys(shapes.eu)) {
    if (NO_LABEL.includes(code)) continue;
    const [x, y] = shapes.c[code];
    const [dx, dy] = LABEL_SHIFT[code] ?? [0, 0];
    map.append(svg("text", { x: x + dx, y: y + dy + 4, "data-label": code }));
  }
}

function renderMap(): void {
  drawMap();
  const texts = td();
  const { colors, decimals } = MAPS[indicator];
  $("time-map")?.setAttribute("aria-label", texts.mapAria);
  document.querySelectorAll<SVGPathElement>("#time-map .europe__country").forEach((path) => {
    const code = path.dataset.code ?? "";
    const value = lineAt(countryLine(code), at);
    path.style.fill = value === undefined ? "" : colors[classOf(value)];
    path.setAttribute("data-tooltip", `${texts.countries[code]} : ${value === undefined ? "—" : formatPercent(value, decimals)}`);
  });
  document.querySelectorAll<SVGTextElement>("#time-map text").forEach((label) => {
    const value = lineAt(countryLine(label.dataset.label ?? ""), at);
    label.textContent = value === undefined ? "" : formatNumber(value, decimals);
    label.style.fill = value !== undefined && [SCALE[0], SCALE[5]].includes(colors[classOf(value)]) ? "#ffffff" : "#15181b";
  });
  $("time-legend")?.replaceChildren(
    ...legendTexts().map((name, k) => {
      const key = el("span", "", name);
      key.style.setProperty("--key", colors[k]);
      return key;
    }),
  );
}

// ---------- Prévu et réel ----------

/** 4 ans avant l'édition, puis les années prévues. */
function yearBars(): YearBar[] {
  const edition = currentEdition();
  if (!edition) return [];
  const year = Number(edition.edition.slice(0, 4));
  const expected = edition.values[forecasted];
  const bars: YearBar[] = [];
  for (let k = -4; k < expected.length; k++) {
    bars.push({ year: year + k, actual: forecasts.outcome(forecasted, year + k), expected: k < 0 ? undefined : expected[k] });
  }
  return bars;
}

/** Rectangles des années, communs à l'écran et à l'image. `zero` : hauteur de l'axe. */
function layoutBars(bars: YearBar[], width: number, height: number): { boxes: BarBox[]; zero: number; column: number } {
  const values = bars.flatMap(({ actual, expected }) => [actual ?? 0, expected ?? 0]);
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  // Place pour les chiffres au-dessus et au-dessous des barres.
  const [top, bottom] = [18, low < 0 ? 18 : 0];
  const scale = (height - top - bottom) / (high - low || 1);
  const zero = top + high * scale;
  const column = width / bars.length;
  const thick = Math.min(26, column * 0.34);
  const boxes = bars.flatMap(({ actual, expected }, k) => {
    const shown = [actual === undefined ? null : { value: actual, expected: false }, expected === undefined ? null : { value: expected, expected: true }]
      .filter((bar) => bar !== null);
    const left = (k + 0.5) * column - (shown.length * (thick + 2) - 2) / 2;
    return shown.reverse().map((bar, n) => {
      const size = Math.max(1.5, Math.abs(bar.value) * scale);
      return { ...bar, x: left + n * (thick + 2), y: bar.value >= 0 ? zero - size : zero, width: thick, height: size };
    });
  });
  return { boxes, zero, column };
}

function renderForecast(): void {
  const node = $("time-forecast");
  if (!node) return;
  const texts = td();
  const edition = currentEdition();
  if (!edition) return node.replaceChildren();
  const bars = yearBars();
  const [width, height] = [node.clientWidth || 460, Math.max(150, node.clientHeight)];
  const { boxes, zero, column } = layoutBars(bars, width, height - 20);
  const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": forecastNote() });
  for (const box of boxes) {
    const label = svg("text", {
      x: box.x + box.width / 2,
      y: box.value >= 0 ? box.y - 5 : box.y + box.height + 13,
      class: box.expected ? "time__value is-expected" : "time__value",
    }, formatNumber(box.value, 1));
    root.append(svg("rect", { x: box.x, y: box.y, width: box.width, height: box.height, class: box.expected ? "time__expected" : "time__actual" }), label);
  }
  root.append(svg("line", { x1: 0, x2: width, y1: zero, y2: zero, class: "time__axis" }));
  bars.forEach(({ year }, k) => root.append(svg("text", { x: (k + 0.5) * column, y: height - 4, class: "chart__label", "text-anchor": "middle" }, String(year))));
  node.replaceChildren(root);
  setText("time-forecast-title", texts.timeForecastTitle(monthName(monthOf(edition.edition))));
  setText("time-forecast-note", forecastNote());
}

function forecastNote(): string {
  const edition = currentEdition();
  if (!edition) return "";
  const next = forecasts.nextYear(edition, forecasted);
  const { error, count } = forecasts.usualError(edition, forecasted);
  const season = new Intl.DateTimeFormat(locale(), { month: "long" }).format(new Date(2000, Number(edition.edition.slice(5)) - 1, 1));
  return td().timeForecastNote(
    next?.actual === undefined || next === undefined ? "" : formatNumber(Math.abs(next.actual - next.expected), 1),
    next?.year ?? 0,
    season,
    formatNumber(error, 1),
    count,
  );
}

// ---------- Épisodes proches ----------

function resemblance({ distance }: Episode): string {
  const [very, close, vague, none] = td().timeResemblance;
  return distance <= 0.6 ? very : distance <= CLOSE ? close : distance <= FAR ? vague : none;
}

/** Mesures dont le retrait ferait passer un autre épisode en tête. */
function fragile(closest: Episode): Measure[] {
  if (!comparison) return [];
  const own = comparison;
  return MEASURES.filter((_, k) => Math.abs((own.nearest(at, 1, k)[0]?.month ?? closest.month) - closest.month) > 6);
}

function renderEpisodes(): void {
  const texts = td();
  const episodes = comparison?.nearest(at) ?? [];
  $("time-episodes")?.classList.toggle("is-empty", episodes.length === 0);
  if (!comparison || episodes.length === 0) return;
  const own = comparison;

  const head = el("tr", "", el("th", ""), el("th", "is-main", shortMonth(at)));
  episodes.forEach((episode, k) => {
    const button = el("button", "key", shortMonth(episode.month));
    button.type = "button";
    button.dataset.month = String(episode.month);
    button.style.setProperty("--key", screenColor(EPISODE_COLORS[k]));
    button.setAttribute("data-tooltip", texts.timeJump(monthName(episode.month)));
    head.append(el("th", "", button));
  });
  const body = el("tbody");
  const row = el("tr", "time__likeness", el("th", "", texts.timeLikeness), el("td", ""), ...episodes.map((episode) => el("td", "", resemblance(episode))));
  row.firstElementChild?.setAttribute("data-tooltip", texts.timeLikenessHint);
  body.append(row);
  MEASURES.forEach((id, k) => {
    const name = el("th", "", texts.timeMeasures[id][0]);
    name.scope = "row";
    name.setAttribute("data-tooltip", texts.timeMeasures[id][1]);
    const line = el("tr", "", name, el("td", "is-main", measureText(id, own.values(at)?.[k])));
    for (const { month } of episodes) {
      const far = Math.abs(own.gaps(at, month)[k]) > 1;
      line.append(el("td", far ? "is-far" : "", measureText(id, own.values(month)?.[k])));
    }
    body.append(line);
  });
  $("time-table")?.replaceChildren(el("thead", "", head), body);
  setText("time-table-key", texts.timeTableKey);
  renderFollowed(episodes);
}

/** Position dans la fenêtre « 12 mois avant, 24 mois après » : clé qui se trie comme une date. */
const slot = (k: number) => String(k + BEFORE).padStart(3, "0");

function followedSeries(episodes: Episode[]): ChartSeries[] {
  if (!series) return [];
  const values = series[followed];
  const path = (month: number) =>
    Array.from({ length: BEFORE + AFTER + 1 }, (_, i) => i - BEFORE).flatMap((k) => {
      const value = month + k <= last ? values.get(month + k) : undefined;
      return value === undefined ? [] : [{ date: slot(k), value }];
    });
  return [
    ...episodes.map((episode, k) => ({ points: path(episode.month), color: EPISODE_COLORS[k] })),
    { points: path(at), color: COLORS.accent },
  ];
}

function followedDisplay(): Display {
  const decimals = followed === "deposit" ? 2 : 1;
  return { label: "", hint: "", explanation: "", kind: followed === "esi" ? "index" : "rate", decimals, monthly: true };
}

const followedLabels = () => [-12, 0, 12, 24].map((k) => ({ index: k + BEFORE, text: td().timeOffset(k) }));

/** « Après juin 2008 : 4,0 %, puis −0,1 % un an plus tard et 1,5 % deux ans plus tard. » */
function followedNote(episode: Episode): string {
  const values = [0, 12, 24].map((k) => series?.[followed].get(episode.month + k));
  if (values.some((v) => v === undefined)) return "";
  const [start, one, two] = (values as number[]).map(followedText);
  return td().timeFollowedNote(td().timeFollowed[followed], monthName(episode.month), start, one, two);
}

function renderFollowed(episodes: Episode[]): void {
  const node = $("time-followed");
  if (!node) return;
  const texts = td();
  const lines = followedSeries(episodes);
  const idle = followedNote(episodes[0]);
  setText("time-followed-title", texts.timeFollowedTitle);
  const names = [shortMonth(at), ...episodes.map((e) => shortMonth(e.month))];
  $("time-followed-legend")?.replaceChildren(
    ...names.map((name, k) => {
      const key = el("span", "key key--line", name);
      key.style.setProperty("--key", screenColor(k === 0 ? COLORS.accent : EPISODE_COLORS[k - 1]));
      return key;
    }),
  );
  setText("time-followed-note", `${idle} ${texts.timeCaution}`);
  const onHover = (date: string | null, values: (number | null)[]) => {
    if (!date) return setText("time-followed-readout", "");
    const shown = [...episodes.map((e) => shortMonth(e.month)), shortMonth(at)];
    const parts = values.flatMap((value, k) => (value === null ? [] : [`${shown[k]} : ${followedText(value)}`])).reverse();
    setText("time-followed-readout", `${texts.timeOffset(Number(date) - BEFORE)}. ${parts.join(", ")}`);
  };
  node.replaceChildren(
    renderDetailChart(lines, followedDisplay(), BEFORE + AFTER, node.clientWidth || 480, Math.max(200, node.clientHeight), onHover, followedLabels()),
  );
  const chart = node.firstElementChild;
  // Mois comparé : un trait au point commun des courbes.
  const label = [...(chart?.querySelectorAll<SVGTextElement>(".chart__label") ?? [])].find((t) => t.textContent === texts.timeOffset(0));
  const x = label?.getAttribute("x");
  if (chart && x) chart.prepend(svg("line", { x1: x, x2: x, y1: 8, y2: Number(chart.getAttribute("height")) - 18, class: "time__zero" }));
}

// ---------- Barre de temps ----------

/** Demi-largeur du curseur : le premier et le dernier mois tombent sous son centre. */
const THUMB = 8;

function drawStrip(): void {
  const strip = $("time-strip");
  if (!strip || !series) return;
  const [width, height] = [strip.clientWidth || 700, 50];
  const x = (month: number) => THUMB + ((month - FIRST) / Math.max(1, last - FIRST)) * (width - 2 * THUMB);
  const values: number[] = [];
  for (let month = FIRST; month <= last; month++) values.push(series.hicp.get(month) ?? 0);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const y = (v: number) => height - 2 - ((v - low) / (high - low || 1)) * (height - 24);
  strip.setAttribute("viewBox", `0 0 ${width} ${height}`);
  strip.replaceChildren(svg("path", { d: linePath(values, (i) => x(FIRST + i), y, false), class: "time__curve" }));
  // Fenêtre étroite : un nom qui toucherait le précédent est laissé à l'infobulle.
  let free = 0;
  for (const [id, period] of EVENTS) {
    const month = monthOf(period);
    const [name, text] = td().timeEvents[id];
    const pin = svg("g", { class: "time__pin", "data-month": month, "data-tooltip": `${monthName(month)} : ${text}` });
    pin.append(svg("line", { x1: x(month), x2: x(month), y1: 15, y2: height }), svg("text", { x: x(month), y: 11 }, x(month) - name.length * 3.2 < free ? "" : name));
    free = Math.max(free, x(month) + name.length * 3.2 + 5);
    strip.append(pin);
  }
  strip.append(svg("line", { id: "time-cursor", y1: 15, y2: height, class: "time__cursor" }));
  moveCursor();
}

function moveCursor(): void {
  const strip = $("time-strip");
  const width = strip?.clientWidth || 700;
  const x = THUMB + ((at - FIRST) / Math.max(1, last - FIRST)) * (width - 2 * THUMB);
  $("time-cursor")?.setAttribute("x1", String(x));
  $("time-cursor")?.setAttribute("x2", String(x));
}

function renderBar(): void {
  const texts = td();
  const slider = $("time-date") as HTMLInputElement | null;
  if (slider) {
    [slider.min, slider.max, slider.value] = [String(FIRST), String(last), String(at)];
    slider.setAttribute("aria-label", texts.dateLabel);
    slider.setAttribute("aria-valuetext", monthName(at));
  }
  setText("time-when", monthName(at));
  setText("time-play", timer ? texts.pause : texts.timePlay);
  setText("time-now", texts.timeBack);
  $("time-now")?.toggleAttribute("disabled", at === last);
  moveCursor();
}

// ---------- Écran ----------

function choices(id: string, names: Record<string, string>, active: string): void {
  document.querySelectorAll<HTMLButtonElement>(`#${id} button`).forEach((button) => {
    button.textContent = names[button.dataset.value ?? ""];
    button.classList.toggle("is-active", button.dataset.value === active);
    button.setAttribute("aria-pressed", String(button.dataset.value === active));
  });
}

function render(): void {
  const texts = td();
  const ready = shapes !== null && series !== null && last > 0;
  for (const id of ["time-content", "time-bar"]) $(id)?.toggleAttribute("hidden", !ready);
  $("time-empty")?.toggleAttribute("hidden", ready);
  setText("time-empty", failed || timeline.error ? texts.unavailable : texts.timeLoading);
  if (!ready) return setHeading("time", texts.screens.time);
  const { title, sub } = heading();
  setHeading("time", title, sub);
  choices("time-views", texts.timeViews, view);
  for (const name of VIEWS) $(`time-${name}`)?.toggleAttribute("hidden", name !== view);
  if (view === "episodes") {
    choices("time-followed-choice", texts.timeFollowed, followed);
    renderEpisodes();
  } else {
    choices("time-indicators", texts.timeMaps, indicator);
    choices("time-forecast-choice", texts.timeForecasts, forecasted);
    const keys = [["time__key--expected", texts.timeExpected], ["time__key--actual", texts.timeActual]];
    $("time-forecast-legend")?.replaceChildren(...keys.map(([style, name]) => el("span", `key ${style}`, name)));
    renderFigures();
    renderMap();
    renderForecast();
  }
  renderBar();
}

/** Affichage complet : la barre de temps aussi (langue, largeur ou données nouvelles). */
function renderAll(): void {
  render();
  drawStrip();
}

function stop(): void {
  window.clearInterval(timer);
  timer = 0;
}

/** Rejoue de 2001 à aujourd'hui, sur la carte. */
function play(): void {
  if (timer) {
    stop();
    return render();
  }
  view = "travel";
  if (at >= last) at = FIRST;
  timer = window.setInterval(() => {
    if (!isShown("time")) return stop();
    at = Math.min(last, at + 1);
    if (at === last) stop();
    render();
  }, FRAME_MS);
  render();
}

function goTo(month: number): void {
  if (!Number.isFinite(month)) return;
  stop();
  at = Math.min(last, Math.max(FIRST, month));
  render();
}

export async function timePng(): Promise<Uint8Array | null> {
  if (!shapes || !series || !comparison) return null;
  const texts = td();
  const { title, sub } = heading();
  const episodes = comparison.nearest(at);
  if (view === "episodes") {
    if (episodes.length === 0) return null;
    const own = comparison;
    return renderEpisodesImage({
      title,
      note: sub,
      head: ["", shortMonth(at), ...episodes.map((e) => shortMonth(e.month))],
      rows: MEASURES.map((id, k) => [
        texts.timeMeasures[id][0],
        ...[at, ...episodes.map((e) => e.month)].map((month) => measureText(id, own.values(month)?.[k])),
      ]),
      colors: EPISODE_COLORS,
      chartTitle: `${texts.timeFollowedTitle} : ${texts.timeFollowed[followed]}`,
      series: followedSeries(episodes),
      display: followedDisplay(),
      labels: followedLabels(),
      text: followedNote(episodes[0]),
      limits: texts.timeCaution,
      source: texts.timeSource,
    });
  }
  const fill = new Map(
    Object.keys(shapes.eu).flatMap((code) => {
      const value = lineAt(countryLine(code), at);
      return value === undefined ? [] : [[code, MAPS[indicator].colors[classOf(value)]] as [string, string]];
    }),
  );
  const bars = yearBars();
  return renderPastImage({
    title,
    note: at < last ? sub : "",
    shapes,
    fill,
    mapTitle: `${texts.timeMaps[indicator]}, ${monthName(at)}`,
    legend: legendTexts().map((name, k) => ({ name, color: MAPS[indicator].colors[k] })),
    figures: figures(at).map(([name, value]) => [name, value]),
    chartTitle: `${texts.timeForecasts[forecasted]}, %`,
    bars,
    layout: (width, height) => layoutBars(bars, width, height),
    keys: [texts.timeExpected, texts.timeActual],
    text: forecastNote(),
    source: texts.timeSource,
  });
}

export async function loadTime(): Promise<void> {
  renderAll();
  shapes ??= (await import("./europe-shapes.json")).default as unknown as Shapes;
  await timeline.load(() => {
    build().then(
      () => {
        failed = false;
        renderAll();
      },
      (err) => {
        console.error("Machine à remonter le temps :", err);
        failed = true;
        renderAll();
      },
    );
  });
}

export function resizeTime(): void {
  renderAll();
}

export function setupTime(): void {
  const group = (id: string, values: readonly string[], choose: (value: string) => void) => {
    $(id)?.append(
      ...values.map((value) => {
        const button = el("button");
        button.type = "button";
        button.dataset.value = value;
        return button;
      }),
    );
    $(id)?.addEventListener("click", (event) => {
      const value = (event.target as Element | null)?.closest<HTMLElement>("button")?.dataset.value;
      if (!value) return;
      choose(value);
      render();
    });
  };
  group("time-views", VIEWS, (value) => {
    if (value === "episodes") stop();
    view = value as typeof view;
  });
  group("time-indicators", Object.keys(MAPS), (value) => keep("glaux.time.indicator", (indicator = value)));
  group("time-forecast-choice", FORECASTS, (value) => keep("glaux.time.forecast", (forecasted = value as Forecasted)));
  group("time-followed-choice", FOLLOWED, (value) => keep("glaux.time.followed", (followed = value as Followed)));
  const monthUnder = (event: Event) =>
    Number((event.target as Element | null)?.closest<HTMLElement | SVGElement>("[data-month]")?.dataset.month);
  // D'un épisode du tableau à la carte et aux prévisions de ce mois-là.
  $("time-table")?.addEventListener("click", (event) => {
    if (!Number.isFinite(monthUnder(event))) return;
    view = "travel";
    goTo(monthUnder(event));
  });
  $("time-strip")?.addEventListener("click", (event) => goTo(monthUnder(event)));
  $("time-date")?.addEventListener("input", (event) => goTo(Number((event.target as HTMLInputElement).value)));
  $("time-play")?.addEventListener("click", play);
  $("time-now")?.addEventListener("click", () => goTo(last));
}
