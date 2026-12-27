// Écran « Aujourd'hui » : une phrase, l'essentiel de la zone euro (8 indicateurs ; les 12 sur
// demande), d'où vient l'inflation, ce qui sort de l'ordinaire, les prochains rendez-vous avec
// l'attendu de la BCE, et les actualités.
// Rust calcule les rangs et les records (today.rs) ; la décomposition vient de inflation.ts.

import { invoke } from "@tauri-apps/api/core";

import { formatEventDate, upcomingEvents, type AgendaKind } from "./agenda";
import { COLORS, renderDetailChart } from "./chart";
import { renderTodayImage } from "./desk-export";
import { setHeading } from "./desk-heading";
import { articleItem } from "./desk-press";
import { components, outlook, press } from "./desk-source";
import { $, el, keep, load, setText, svg } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent, formatValue } from "./format";
import { td } from "./i18n-desk";
import { locale } from "./i18n";
import { countryName, splitCountrySeries, type Display } from "./indicators";
import { history, readPrices, type Contribution } from "./inflation";
import { renderStacked } from "./stacked";
import type { DashboardView, Observation, Release, TodayRow, TodayView, Unusual } from "./types";

const MONTHS = 60;
/** Actualités et records montrés. */
const NEWS = 3;
const RECORDS = 3;
/** Lignes montrées au départ : tout l'écran tient alors dans une fenêtre d'ordinateur portable. */
const ESSENTIAL = ["hicp", "core_inflation", "gdp_yoy", "esi", "unemployment", "deposit_rate", "yield_10y", "spread_fr"];
/** Prévisions annuelles de la BCE : indicateurs concernés. */
const PROJECTED = ["hicp", "core_inflation", "gdp_yoy", "unemployment"];

let view: TodayView | null = null;
let selected = "hicp";
let complete = load("glaux.today.rows") === "all";
let request = 0;
let chartRequest = 0;
let displayOf: (id: string) => Display | undefined = () => undefined;
let dashboard: () => DashboardView | null = () => null;
/** Ouvre la fiche d'une publication à venir (desk-brief.ts). */
let openRelease: (kind: AgendaKind) => void = () => undefined;

function rowName(id: string, display: Display): string {
  return td().names[id] ?? display.label;
}

// ---------- Tableau ----------

function spark(values: number[]): SVGSVGElement {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const point = (v: number, i: number) =>
    `${(1 + (i / Math.max(1, values.length - 1)) * 72).toFixed(1)},${(18 - (16 * (v - low)) / (high - low || 1)).toFixed(1)}`;
  return svg("svg", { width: 74, height: 20, "aria-hidden": "true" }, svg("polyline", { points: values.map(point).join(" "), class: "today__spark" }));
}

/** Les 10 % les plus bas ou les plus hauts : seuils et couleurs du tableau de conjoncture. */
const extreme = (rank: number): "low" | "high" | undefined => (rank < 0.1 ? "low" : rank > 0.9 ? "high" : undefined);

const shownRows = (): TodayRow[] => (view?.rows ?? []).filter((row) => complete || ESSENTIAL.includes(row.id));

function place(row: TodayRow, display: Display): SVGSVGElement {
  const x = (v: number) => 4 + ((v - row.min) / (row.max - row.min || 1)) * 98;
  const text = td().placeHint(
    Math.round(row.rank * 100),
    formatValue(row.min, display),
    formatValue(row.max, display),
    formatFullPeriod(row.from, true),
  );
  return svg(
    "svg",
    { width: 106, height: 20, role: "img", "aria-label": text, "data-tooltip": text },
    svg("line", { x1: 4, x2: 102, y1: 10, y2: 10, class: "today__range" }),
    svg("line", { x1: x(row.low), x2: x(row.high), y1: 10, y2: 10, class: "today__middle" }),
    svg("rect", { x: x(row.latest.value) - 2, y: 2, width: 4, height: 16, class: `today__now is-${extreme(row.rank) ?? "usual"}` }),
  );
}

/** Année de la prévision affichée : l'année en cours jusqu'en juin, puis la suivante (même règle dans note.rs). */
function projectionYear(): number {
  const years = (dashboard()?.forecasts ?? []).filter((s) => s.source === "ecb").flatMap((s) => s.values.map((v) => v.year));
  const today = new Date();
  const year = today.getFullYear() + (today.getMonth() < 6 ? 0 : 1);
  return years.includes(year) ? year : today.getFullYear();
}

function projection(id: string): number | undefined {
  const set = dashboard()?.forecasts?.find((s) => s.source === "ecb");
  return PROJECTED.includes(id) ? set?.values.find((v) => v.indicator === id && v.year === projectionYear())?.value : undefined;
}

function renderTable(): void {
  const table = $("today-table");
  if (!table || !view) return;
  const texts = td();
  const header = el("tr");
  const columns = ["", texts.colLatest, texts.colBefore, texts.colFiveYears, texts.colPlace, texts.colEcb(projectionYear())];
  header.append(
    ...columns.map((name) => {
      const cell = el("th", "", name);
      cell.scope = "col";
      return cell;
    }),
  );
  (header.lastChild as HTMLElement).setAttribute("data-tooltip", texts.ecbHint(projectionYear()));
  const body = el("tbody");
  for (const row of shownRows()) {
    const display = displayOf(row.id);
    if (!display) continue;
    const line = el("tr", row.id === selected ? "is-selected" : "");
    line.dataset.id = row.id;
    line.tabIndex = 0;
    const name = el("th", "", rowName(row.id, display));
    name.scope = "row";
    name.setAttribute("data-tooltip", display.hint);
    const latest = el("td", "is-main", formatValue(row.latest.value, display));
    latest.setAttribute("data-tooltip", formatFullPeriod(row.latest.date, display.monthly));
    const before = el("td", "", row.previous ? formatValue(row.previous.value, display) : "—");
    if (row.previous) before.setAttribute("data-tooltip", formatFullPeriod(row.previous.date, display.monthly));
    const ecb = projection(row.id);
    line.append(
      name,
      latest,
      before,
      el("td", "", spark(row.spark)),
      el("td", "", place(row, display)),
      el("td", "", ecb === undefined ? "" : formatValue(ecb, display)),
    );
    body.append(line);
  }
  table.replaceChildren(el("thead", "", header), body);
  setText("today-key", texts.placeKey);
  setText("today-more", complete ? texts.fewerRows : texts.moreRows(view.rows.length));
}

// ---------- Courbe : décomposition de l'inflation, ou la ligne choisie ----------

export function legend(node: HTMLElement | null, line: string): void {
  const keys = td().parts.map((name, k) => {
    const key = el("span", "key", name);
    key.style.setProperty("--key", `var(--${["energie", "services", "aliments", "biens"][k]})`);
    return key;
  });
  node?.replaceChildren(...keys, el("span", "key key--line", line));
}

/** Total publié quand il est connu (la somme des composantes s'en écarte de 0,05 point au plus). */
export function publishedTotals(months: Contribution[], published: Observation[]): number[] {
  const known = new Map(published.map((o) => [o.date, o.value]));
  return months.map((m) => known.get(m.period) ?? m.total);
}

async function renderChart(): Promise<void> {
  const node = $("today-chart");
  if (!node) return;
  const texts = td();
  const current = ++chartRequest;
  const [width, height] = [node.clientWidth || 480, Math.max(240, node.clientHeight)];
  const prices = components.value && readPrices(components.value.data);
  if (selected === "hicp" && prices) {
    const published = await invoke<Observation[]>("get_history", { id: "hicp", months: MONTHS, until: null }).catch(() => []);
    if (current !== chartRequest) return;
    const months = history(prices, MONTHS);
    const totals = publishedTotals(months, published);
    const read = (i: number | null) => {
      const k = i ?? months.length - 1;
      const month = months[k];
      if (!month) return;
      const part = (n: number) => formatNumber(month.parts[n], 1, true);
      const total = formatPercent(totals[k]);
      setText("today-readout", texts.breakdownReadout(formatFullPeriod(month.period, true), total, part(0), part(1)));
    };
    setText("today-chart-title", texts.breakdown);
    legend($("today-legend"), texts.headline);
    node.replaceChildren(renderStacked({ months, totals }, width, height, read));
    read(null);
    return;
  }
  const row = view?.rows.find((r) => r.id === selected);
  const display = row && displayOf(row.id);
  if (!row || !display) return;
  const points = await invoke<Observation[]>("get_history", { id: row.id, months: MONTHS, until: null }).catch(() => []);
  if (current !== chartRequest) return;
  setText("today-chart-title", rowName(row.id, display));
  $("today-legend")?.replaceChildren(el("span", "", display.explanation));
  const idle = `${formatFullPeriod(row.latest.date, display.monthly)} : ${formatValue(row.latest.value, display)}`;
  setText("today-readout", idle);
  const onHover = (date: string | null, [value]: (number | null)[]) =>
    setText("today-readout", date && typeof value === "number" ? `${formatFullPeriod(date, display.monthly)} : ${formatValue(value, display)}` : idle);
  node.replaceChildren(renderDetailChart([{ points, color: COLORS.accent }], display, MONTHS, width, height, onHover));
}

// ---------- Inhabituel, à venir, actualités ----------

/** « Chômage, Grèce » ; « Écart de taux France-Allemagne ». */
function unusualName(id: string): string | null {
  const spread = /^spread_([a-z]{2})$/.exec(id);
  if (spread) return td().spreadName(countryName(spread[1]));
  const display = displayOf(id);
  if (!display) return null;
  const country = splitCountrySeries(id)?.[1] ?? /^yield_([a-z]{2})$/.exec(id)?.[1];
  return `${display.label}, ${countryName(country)}`;
}

/** Au plus deux records par indicateur : la liste reste variée. */
function records(): Unusual[] {
  const count = new Map<string, number>();
  return (view?.unusual ?? []).filter((item) => {
    const base = item.id.replace(/_[a-z]{2}$/, "");
    count.set(base, (count.get(base) ?? 0) + 1);
    return (count.get(base) ?? 0) <= 2 && unusualName(item.id) !== null;
  });
}

/** [nom, « 7,7 %, au plus bas depuis nov. 2008 »] */
function unusualItems(): [string, string][] {
  const texts = td();
  return records().slice(0, RECORDS).flatMap((item) => {
    const display = displayOf(item.id);
    if (!display) return [];
    const value = formatValue(item.latest.value, display);
    const text = item.since
      ? texts.unusualText(value, item.highest, formatFullPeriod(item.since, true))
      : texts.unusualRecord(value, item.highest, formatFullPeriod(item.from, true));
    return [[unusualName(item.id) ?? "", text] as [string, string]];
  });
}

function renderUnusual(): void {
  if (!view) return;
  const texts = td();
  const items = unusualItems().map(([name, text]) => el("li", "", el("b", "", name), el("span", "soft", text)));
  $("today-unusual")?.replaceChildren(...(items.length ? items : [el("li", "soft", texts.unusualNone)]));
  setText("today-chance", view.compared ? texts.unusualChance(view.extreme, view.compared, Math.round(view.compared / 10)) : "");
}

function releaseName(release: Release): string {
  return `${td().indicators[release.indicator]}, ${formatFullPeriod(release.period, true)}`;
}

function renderAgenda(): void {
  const texts = td();
  const events = upcomingEvents(dashboard()?.agenda).sort((a, b) => a.date.getTime() - b.date.getTime());
  const releases = outlook.value?.upcoming ?? [];
  const deposit = view?.rows.find((r) => r.id === "deposit_rate")?.latest.value;
  const items = events.map((event) => {
    const release = releases.find((r) => (event.kind === "hicp" ? r.indicator === "hicp" : event.kind === "gdp" && r.indicator === "gdp_qoq"));
    const [title, detail] = release
      ? [
          releaseName(release),
          [
            release.expected === null ? "" : texts.expected(formatPercent(release.expected)),
            release.previous === null ? "" : texts.lastKnown(formatPercent(release.previous)),
          ]
            .filter(Boolean)
            .join(", "),
        ]
      : [
          event.kind === "ecb" ? texts.ecbDecision : event.label,
          event.kind === "ecb" && deposit !== undefined ? texts.depositNow(formatPercent(deposit, 2)) : "",
        ];
    const link = el("button", "calendar__open", title);
    link.type = "button";
    link.addEventListener("click", () => openRelease(event.kind));
    const item = el("li", "dated", el("span", "dated__when", formatEventDate(event.date)), el("div", "", el("b", "", link), el("span", "soft", detail)));
    item.setAttribute("data-tooltip", event.hint);
    return item;
  });
  $("today-agenda")?.replaceChildren(...items);
}

/** Politique monétaire, prix, activité… d'abord ; au plus deux articles d'une même source. */
function renderPress(): void {
  const count = new Map<string, number>();
  const chosen = (press.value?.data ?? []).filter((article) => {
    if (article.topic === "other" || (count.get(article.source) ?? 0) >= 2) return false;
    count.set(article.source, (count.get(article.source) ?? 0) + 1);
    return true;
  });
  const empty = el("li", "soft", press.error ? td().unavailable : td().loading);
  $("today-press")?.replaceChildren(...(chosen.length ? chosen.slice(0, NEWS).map((a) => articleItem(a, true)) : [empty]));
}

// ---------- Titre ----------

function headline(): { title: string; sub: string } {
  const texts = td();
  const hicp = view?.rows.find((r) => r.id === "hicp");
  if (!view || !hicp) return { title: texts.screens.today, sub: texts.loading };
  const change = hicp.previous ? hicp.latest.value - hicp.previous.value : 0;
  let title = texts.headlineInflation(formatPercent(hicp.latest.value), change);
  // Le record le plus ancien, zone euro et écarts de taux d'abord.
  const list = records().filter((u) => u.months >= 60);
  const wide = list.find((u) => u.id.startsWith("spread_fr") || !splitCountrySeries(u.id)) ?? list[0];
  const name = wide && unusualName(wide.id);
  const prices = components.value && readPrices(components.value.data);
  const last = prices && history(prices, 1)[0];
  if (wide && name) title += texts.headlineUnusual(name, wide.highest, (wide.since ?? wide.from).slice(0, 4));
  else if (last && last.parts[0] > 0) title += texts.headlineEnergy(formatPercent((last.parts[0] / last.total) * 100, 0));
  const date = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  return { title, sub: texts.todaySub(date) };
}

function heading(): void {
  const { title, sub } = headline();
  setHeading("today", title, sub);
}

// ---------- Écran ----------

function renderAll(): void {
  const texts = td();
  const ready = (view?.rows.length ?? 0) > 0;
  $("today-content")?.toggleAttribute("hidden", !ready);
  $("today-empty")?.toggleAttribute("hidden", ready);
  setText("today-empty", texts.loading);
  setText("today-unusual-title", texts.unusual);
  setText("today-agenda-title", texts.comingUp);
  setText("today-press-title", texts.screens.press);
  setText("today-to-calendar", texts.allSurprises);
  setText("today-to-press", texts.allPress);
  heading();
  if (!ready) return;
  renderTable();
  renderUnusual();
  renderAgenda();
  renderPress();
}

/** Image : la phrase, l'essentiel, d'où vient l'inflation, ce qui sort de l'ordinaire. */
export async function todayPng(): Promise<Uint8Array | null> {
  const prices = components.value && readPrices(components.value.data);
  if (!view || view.rows.length === 0 || !prices) return null;
  const texts = td();
  const published = await invoke<Observation[]>("get_history", { id: "hicp", months: MONTHS, until: null }).catch(() => []);
  const months = history(prices, MONTHS);
  const { title, sub } = headline();
  return renderTodayImage({
    title,
    note: sub,
    head: ["", texts.colLatest, texts.colBefore, texts.colPlace],
    rows: view.rows.flatMap((row) => {
      const display = displayOf(row.id);
      if (!display || !ESSENTIAL.includes(row.id)) return [];
      const at = (v: number) => (v - row.min) / (row.max - row.min || 1);
      const before = row.previous ? formatValue(row.previous.value, display) : "—";
      return [{
        cells: [rowName(row.id, display), formatValue(row.latest.value, display), before],
        low: at(row.low),
        high: at(row.high),
        now: at(row.latest.value),
        extreme: extreme(row.rank),
      }];
    }),
    key: texts.placeKey,
    chartTitle: texts.breakdown,
    chart: { months, totals: publishedTotals(months, published) },
    parts: texts.parts,
    line: texts.headline,
    unusualTitle: texts.unusual,
    unusual: unusualItems(),
    source: texts.todaySource,
  });
}

/** Actualités seules, quand la fenêtre reste ouverte sur cet écran (desk.ts). */
export function refreshTodayPress(): void {
  void press.load(renderPress);
}

/** Le cache d'abord, puis les historiques de 10 ans s'ils manquent (comme la carte). */
/** Dernier chiffre d'une ligne, pour « Comprendre » (desk-help.ts) ; rien tant que l'écran n'a pas été lu. */
export function todayFigure(id: string): { name: string; value: string; date: string; share: number } | null {
  const row = view?.rows.find((r) => r.id === id);
  const display = row && displayOf(id);
  if (!row || !display) return null;
  return {
    name: rowName(id, display),
    value: formatValue(row.latest.value, display),
    date: formatFullPeriod(row.latest.date, true),
    share: Math.round(row.rank * 100),
  };
}

export async function loadToday(): Promise<void> {
  const current = ++request;
  renderAll();
  if (view) void renderChart();
  void components.load(() => {
    if (selected === "hicp" && view) void renderChart();
    heading();
  });
  void outlook.load(renderAgenda);
  void press.load(renderPress);
  for (const complete of ["cache", "eurostat", "all"]) {
    try {
      const next = await invoke<TodayView>("get_today", { complete });
      if (current !== request) return;
      const first = view === null;
      view = next;
      renderAll();
      if (first || complete === "all") void renderChart();
      if (next.rows.length === 0) return;
    } catch (err) {
      console.error("Écran « Aujourd'hui » indisponible :", err);
      if (!view) setText("today-empty", td().unavailable);
      return;
    }
  }
}

export function resizeToday(): void {
  void renderChart();
}

export function setupToday(
  display: (id: string) => Display | undefined,
  getDashboard: () => DashboardView | null,
  open: (screen: string) => void,
  release: (kind: AgendaKind) => void,
): void {
  displayOf = display;
  openRelease = release;
  dashboard = getDashboard;
  const choose = (event: Event) => {
    const row = (event.target as Element | null)?.closest<HTMLElement>("tr[data-id]");
    if (!row?.dataset.id || row.dataset.id === selected) return;
    selected = row.dataset.id;
    document.querySelectorAll<HTMLElement>("#today-table tr[data-id]").forEach((line) => line.classList.toggle("is-selected", line === row));
    void renderChart();
  };
  $("today-table")?.addEventListener("click", choose);
  $("today-table")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") choose(event);
  });
  $("today-more")?.addEventListener("click", () => {
    complete = !complete;
    keep("glaux.today.rows", complete ? "all" : "essential");
    // La ligne choisie vient d'être cachée : retour à l'inflation.
    if (!shownRows().some((row) => row.id === selected)) selected = "hicp";
    renderTable();
    void renderChart();
  });
  $("today-to-calendar")?.addEventListener("click", () => open("calendar"));
  $("today-to-press")?.addEventListener("click", () => open("press"));
}
