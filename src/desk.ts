// Fenêtre de Glaux (desk.html), ouverte depuis le panneau (⌘D) ou le menu de l'icône : un écran à
// la fois, choisi à gauche. Ici, la navigation, « Sorti récemment » (écran du calendrier) et l'écran
// « Zone euro et pays », en deux affichages :
// - tableau de conjoncture (13 mois, couleur selon le rang sur 10 ans) et courbe de la ligne choisie ;
// - fiche : l'essentiel en phrases, tableau comparé, quatre courbes ; PDF A4.
// Les autres écrans ont chacun leur fichier : desk-today, desk-time, desk-press, desk-calendar, desk-banks,
// desk-europe, desk-simulator, desk-taylor, desk-debt, desk-journal, desk-sources.
// Rust calcule (conjuncture.rs) ; ici, seulement de l'affichage.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { COLORS, renderDetailChart, type ChartSeries } from "./chart";
import { debtPng, loadDebt, resizeDebt, setupDebt } from "./desk-debt";
import { banksPng, loadBanks, resizeBanks, setupBanks } from "./desk-banks";
import { briefOpen, briefPng, closeBrief, openBrief, setupBrief } from "./desk-brief";
import { loadCalendar, resizeCalendar, setupCalendar } from "./desk-calendar";
import { closeHelp, helpFor, openHelp, setupHelp } from "./desk-help";
import { europePng, loadEurope, resizeEurope, setupEurope, showEuropeAt } from "./desk-europe";
import { renderMapImage, renderSheetPage, saveSheetPdf, type MapImage, type SheetPage } from "./desk-export";
import { setHeading, showScreen } from "./desk-heading";
import { askForecast, journalPng, loadJournal, setupJournal } from "./desk-journal";
import { loadPress, setupPress } from "./desk-press";
import { loadSimulator, resizeSimulator, setupSimulator, simulatorPng } from "./desk-simulator";
import { banks, components, debt, europe, outlook, press, timeline } from "./desk-source";
import { loadSources } from "./desk-sources";
import { loadTaylor, renderTaylorChart, setupTaylor, taylorPng } from "./desk-taylor";
import { loadTime, resizeTime, setupTime, timePng } from "./desk-time";
import { loadToday, refreshTodayPress, resizeToday, setupToday, todayPng } from "./desk-today";
import { copyPng, savePng } from "./export";
import {
  IS_MAC,
  announcedText,
  formatChange,
  formatDateLine,
  formatFullPeriod,
  formatPeriod,
  formatUpdate,
  formatValue,
  isQuarter,
  keys,
  parsePeriod,
  setAnnounced,
  shortValue,
} from "./format";
import { locale, setLang, t } from "./i18n";
import { td } from "./i18n-desk";
import {
  COUNTRY_CODES,
  countryArticle,
  countryCode,
  countryIn,
  countryName,
  displayFor,
  groupFor,
  splitCountrySeries,
  type Display,
} from "./indicators";
import { choosePlace, place } from "./place";
import { setTheme, setupTheme, theme, type Theme } from "./theme";
import { setupTooltips } from "./tooltip";
import type { DashboardView, MapCell, MapRow, MapView, News, Observation, SheetRow, SheetView } from "./types";

/** Écrans, dans l'ordre du menu. « sheet » est le deuxième affichage de « map » : une seule entrée. */
const TABS = ["today", "calendar", "press", "europe", "map", "sheet", "banks", "time", "simulator", "taylor", "debt", "journal", "sources"] as const;
type Tab = (typeof TABS)[number];
const MENU: { group?: string; tabs: Tab[] }[] = [
  { group: "follow", tabs: ["today", "calendar", "press"] },
  { group: "compare", tabs: ["europe", "map", "banks", "time"] },
  { group: "simulate", tabs: ["simulator", "taylor", "debt", "journal"] },
  { tabs: ["sources"] },
];
/** Raccourcis : ⌘1 à ⌘9 puis ⌘0, dans l'ordre du menu ; ⌘T aussi pour remonter le temps. */
const NUMBERED: Tab[] = MENU.flatMap(({ tabs }) => tabs);
/** Écrans qui s'exportent en image (la fiche : en PDF). */
const EXPORTED: Tab[] = ["today", "time", "banks", "europe", "simulator", "map", "sheet", "taylor", "debt", "journal", "calendar"];

// ---------- État ----------

let dashboard: DashboardView | null = null;
let tab: Tab = TABS.find((name) => name === load("glaux.desk.screen")) ?? "today";
/** Dernier affichage de « Zone euro et pays ». */
let countryView: Tab = load("glaux.desk.view") === "sheet" ? "sheet" : "map";
/** Pays affiché (undefined : zone euro) ; choix commun à tous les écrans (place.ts). */
let country = COUNTRY_CODES.find((code) => code === place());
/** Fiche pays : pays de comparaison (undefined : zone euro). */
let compare = COUNTRY_CODES.find((code) => code === load("glaux.desk.compare"));
let map: MapView | null = null;
let sheet: SheetView | null = null;
let news: News[] = [];
/** Ligne de la carte dont la courbe est affichée : sa place (« hicp ») vaut pour tous les pays. */
let focusBase = "hicp";
let focusMonths = 60;
/** Historique de 10 ans incomplet (couleurs sur 5 ans par endroits), et encore en téléchargement ? */
let partial = false;
let completing = false;
/** Numéros des dernières demandes : une réponse arrivée en retard est ignorée. */
let mapRequest = 0;
let focusRequest = 0;
let sheetRequest = 0;

const USUAL_MONTHS = 60;
const REFERENCE_YEARS = 10;

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Stockage indisponible : le choix vaut pour cette session.
  }
}

const $ = (id: string) => document.getElementById(id);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function setText(id: string, text: string): void {
  const node = $(id);
  if (node) node.textContent = text;
}

// ---------- Présentation des séries ----------

/**
 * Présentation d'une ligne. Taux et écarts par pays : dans le panneau, leur libellé est le nom
 * du pays (groupes) ; ici, le pays est déjà choisi, on affiche la mesure.
 */
function rowDisplay(id: string): Display | undefined {
  const spreadGroup = groupFor("spreads");
  // Écart entre deux pays au choix : « spread_fr_it » (mêmes unités que l'écart avec l'Allemagne).
  const pair = /^spread_([a-z]{2})_([a-z]{2})$/.exec(id);
  const format = pair && displayFor("spread_fr");
  if (pair && format) {
    const [own, other] = [countryName(pair[1]), countryName(pair[2])];
    return { ...format, label: t().spreadLabel(countryArticle(pair[2])), hint: t().spreadHint(own, other) };
  }
  const display = displayFor(id);
  if (!display) return undefined;
  if (/^yield_[a-z]{2}$/.test(id)) {
    return { ...display, label: t().yieldLabel, explanation: groupFor("yields")?.explanation ?? "" };
  }
  if (id.startsWith("spread_")) {
    return { ...display, label: t().spreadLabel(countryArticle("de")), explanation: spreadGroup?.explanation ?? "" };
  }
  return display;
}

/** « hicp_fr », « hicp » → « hicp » ; « yield_fr » → « yield » : la même ligne d'un pays à l'autre. */
function baseOf(id: string): string {
  const split = splitCountrySeries(id);
  if (split) return split[0];
  return id.replace(/^(yield|spread)(_[a-z]{2}){1,2}$/, "$1");
}

/** Équivalent d'une ligne quand on passe de la zone euro à un pays, et retour. */
const EQUIVALENT: Record<string, string> = { yield: "yield_10y", yield_10y: "yield" };

function focusedRow(): MapRow | undefined {
  const rows = map?.rows ?? [];
  const find = (base: string | undefined) => rows.find((row) => baseOf(row.id) === base);
  return find(focusBase) ?? find(EQUIVALENT[focusBase]) ?? rows[0];
}

// ---------- Carte ----------

/** Classe de couleur : 10 % les plus bas, bas, habituel (la moitié du milieu), haut, 10 % les plus hauts. */
function rankClass(rank: number): number {
  if (rank < 0.1) return 0;
  if (rank < 0.25) return 1;
  if (rank <= 0.75) return 2;
  return rank <= 0.9 ? 3 : 4;
}

function cellText(cell: MapCell, display: Display): string {
  return cell.value === null ? "" : shortValue(cell.value, display);
}

function cellHint(row: MapRow, cell: MapCell, display: Display): string {
  const strings = t();
  const period = formatFullPeriod(cell.period, true);
  if (cell.value === null) return strings.notPublished(period);
  const value = `${display.label}, ${strings.readout(period, formatValue(cell.value, display))}`;
  if (cell.rank === null || !row.from) return `${value}, ${strings.rankNone}`;
  const unit = isQuarter(cell.period) ? strings.rankQuarters : strings.rankMonths;
  const since = formatFullPeriod(row.from, true);
  // Extrêmes de la période : dits comme tels, plutôt que « plus haut que 0 % des mois ».
  const rank =
    cell.value === row.max
      ? strings.rankHighest(since)
      : cell.value === row.min
        ? strings.rankLowest(since)
        : strings.rankText(Math.round(cell.rank * 100), unit, since);
  const median = row.median === null ? "" : ` (${strings.medianText(formatValue(row.median, display))})`;
  return `${value}, ${rank}${median}`;
}

/** Colonnes : mois abrégé, et l'année au premier mois affiché puis en janvier. */
function mapColumns(months: string[]): { month: string; year?: string }[] {
  const format = new Intl.DateTimeFormat(locale(), { month: "short" });
  return months.map((period, k) => {
    const date = parsePeriod(period);
    if (!date) return { month: period };
    const showYear = k === 0 || date.getMonth() === 0;
    return { month: format.format(date), year: showYear ? String(date.getFullYear()) : undefined };
  });
}

function renderMap(): void {
  const table = $("map");
  const empty = $("map-empty");
  if (!table || !empty) return;
  const rows = map?.rows ?? [];
  empty.hidden = rows.length > 0;
  $("map-legend")?.toggleAttribute("hidden", rows.length === 0);
  $("focus")?.toggleAttribute("hidden", rows.length === 0);
  if (!map || rows.length === 0) {
    empty.textContent = t().mapEmpty;
    table.replaceChildren();
    return;
  }

  const head = el("thead", "");
  const header = el("tr", "");
  header.append(el("th", ""));
  for (const { month, year } of mapColumns(map.months)) {
    const cell = el("th", "");
    cell.scope = "col";
    if (year) cell.append(el("span", "map__year", year));
    cell.append(month);
    header.append(cell);
  }
  head.append(header);

  const body = el("tbody", "");
  const selected = focusedRow();
  let theme = "";
  for (const row of rows) {
    const display = rowDisplay(row.id);
    if (!display) continue;
    if (row.theme !== theme) {
      theme = row.theme;
      const line = el("tr", "map__theme");
      const title = el("th", "");
      title.append(el("span", "", t().themes[theme] ?? theme));
      title.colSpan = map.months.length + 1;
      line.append(title);
      body.append(line);
    }
    const line = el("tr", row === selected ? "map__row is-selected" : "map__row");
    line.dataset.id = row.id;
    line.tabIndex = 0;
    const name = el("th", "map__name", display.label);
    name.scope = "row";
    name.setAttribute("data-tooltip", display.hint);
    line.append(name);
    for (const cell of row.cells) {
      const node = el("td", "map__cell", cellText(cell, display));
      node.colSpan = cell.span;
      node.dataset.rank = cell.value === null || cell.rank === null ? "none" : String(rankClass(cell.rank));
      node.setAttribute("data-tooltip", cellHint(row, cell, display));
      line.append(node);
    }
    body.append(line);
  }
  table.replaceChildren(head, body);
  // Écran étroit (démo sur téléphone) : la carte défile, on montre d'abord les derniers mois.
  if (table.parentElement) table.parentElement.scrollLeft = table.scrollWidth;
  renderLegend();
  countryHeading();
}

/** Titre de « Zone euro et pays » : la conclusion de l'affichage choisi. */
function countryHeading(): void {
  const texts = td();
  const name = countryName(country);
  if (map && map.rows.length > 0) {
    // Dernier chiffre de chaque ligne, s'il a une couleur : les 10 % les plus hauts, les plus bas.
    const ranked = map.rows.flatMap(({ id, cells }) => {
      const last = cells.filter((cell) => cell.value !== null).pop();
      return last && last.rank !== null ? [{ name: rowDisplay(id)?.label ?? id, rank: rankClass(last.rank) }] : [];
    });
    const names = (rank: number) => ranked.filter((row) => row.rank === rank).map((row) => row.name);
    const [high, low] = [names(4), names(0)];
    setHeading("map", texts.mapHeadline(name, high.length, low.length, ranked.length), texts.mapHeadlineSub(high, low));
  }
  const value = (base: string) => {
    const row = sheetRow(base);
    const display = row && rowDisplay(row.id);
    return row?.latest && display ? formatValue(row.latest.value, display) : null;
  };
  const [inflation, growth, unemployment] = [value("hicp"), value("gdp_yoy"), value("unemployment")];
  if (inflation && growth && unemployment) setHeading("sheet", texts.sheetHeadline(name, inflation, growth, unemployment));
}

function renderLegend(): void {
  const legend = $("map-legend");
  if (!legend) return;
  const strings = t();
  const keysOf = strings.ranks.map((name, k) => {
    const key = el("span", "map__key", name);
    key.style.setProperty("--key", `var(--rang-${k})`);
    return key;
  });
  const title = el("span", "", strings.mapLegend(partial));
  legend.replaceChildren(title, ...keysOf);
  if (partial) legend.append(el("span", "indicator__sub--gold", completing ? strings.mapPartial : strings.mapMissing));
  legend.setAttribute("data-tooltip", strings.mapLegendHint);
}

/** Vrai si une ligne d'Eurostat (toutes remontent à plus de 10 ans) n'a pas encore ses 10 ans. */
function lacksHistory(view: MapView): boolean {
  const first = parsePeriod(view.months[view.months.length - 1] ?? "");
  if (!first) return false;
  first.setFullYear(first.getFullYear() - REFERENCE_YEARS + 1);
  return view.rows.some((row) => {
    const from = row.from ? parsePeriod(row.from) : null;
    return from !== null && from > first;
  });
}

/**
 * Charge la carte en trois temps : le cache (immédiat), puis les historiques de 10 ans d'Eurostat
 * (quelques secondes la première fois), puis ceux de la BCE (plus lents). Déjà sur le disque :
 * les trois réponses sont immédiates.
 */
async function loadMap(): Promise<void> {
  const request = ++mapRequest;
  for (const complete of ["cache", "eurostat", "all"]) {
    try {
      const view = await invoke<MapView>("get_map", { country: country ?? null, complete });
      if (request !== mapRequest) return;
      map = view;
      partial = lacksHistory(view);
      completing = complete !== "all";
      renderMap();
      if (complete === "cache") void renderFocus();
      if (view.rows.length === 0) return; // premier lancement : rien à compléter
    } catch (err) {
      console.error("Carte indisponible :", err);
      if (request !== mapRequest) return;
      if (!map) {
        setText("map-empty", t().mapFailed);
        $("map-empty")?.removeAttribute("hidden");
      }
      return;
    }
  }
}

// ---------- Courbe de la ligne choisie ----------

function loadHistory(id: string, months: number, until?: string): Promise<Observation[]> {
  return invoke<Observation[]>("get_history", { id, months, until: until ?? null });
}

/** Série de la zone euro comparée (pointillés) : aucune pour la zone euro, les taux ou les écarts. */
function euroSeries(id: string): string | undefined {
  return splitCountrySeries(id)?.[0];
}

/** Courbe du pays, avec `reference` (la zone euro par défaut) en pointillés dessous. */
async function chartSeries(
  id: string,
  months: number,
  reference = euroSeries(id),
): Promise<{ series: ChartSeries[]; euro: boolean }> {
  // Même fenêtre pour les deux courbes : jusqu'à la donnée la plus récente des deux.
  const dates = [id, reference].flatMap((s) => dashboard?.indicators.find((i) => i.id === s)?.latest?.date ?? []);
  const until = reference && dates.length === 2 ? dates.sort()[1] : undefined;
  const [points, euro] = await Promise.all([
    loadHistory(id, months, until),
    reference ? loadHistory(reference, months, until) : Promise.resolve([]),
  ]);
  const series: ChartSeries[] = [{ points, color: COLORS.accent }];
  if (reference && euro.length > 0) series.unshift({ points: euro, color: COLORS.doux, dashed: true });
  return { series, euro: series.length > 1 };
}

async function renderFocus(): Promise<void> {
  const row = focusedRow();
  const display = row && rowDisplay(row.id);
  const indicator = row && dashboard?.indicators.find((i) => i.id === row.id);
  const chart = $("focus-chart");
  if (!row || !display || !indicator || !chart) return;
  const strings = t();
  setText("focus-title", display.label);
  setText("focus-date", `${countryName(country)} · ${formatDateLine(indicator, display)}`);
  setText("focus-value", indicator.latest ? formatValue(indicator.latest.value, display) : "—");
  setText("focus-change", announcedText(row.id, display, "short") || formatChange(indicator, display));
  setText("focus-explain", display.explanation);
  document.querySelectorAll<HTMLButtonElement>("#focus-periods button").forEach((button) => {
    button.classList.toggle("is-active", Number(button.dataset.months) === focusMonths);
  });

  const request = ++focusRequest;
  const months = focusMonths;
  // Historique long : message si le téléchargement dure.
  const timer = window.setTimeout(() => {
    if (request !== focusRequest) return;
    setText("focus-readout", months > USUAL_MONTHS ? strings.loadingLong : "");
    chart.classList.add("is-loading");
  }, 150);
  let loaded: { series: ChartSeries[]; euro: boolean } = { series: [], euro: false };
  try {
    loaded = await chartSeries(row.id, months);
  } catch (err) {
    console.error("Historique indisponible :", err);
  }
  window.clearTimeout(timer);
  if (request !== focusRequest) return;
  chart.classList.remove("is-loading");
  const { series, euro } = loaded;
  const own = series[series.length - 1]?.points ?? [];
  if (own.length < 2) {
    setText("focus-readout", "");
    chart.replaceChildren(el("p", "detail__empty", months > USUAL_MONTHS ? strings.longFailed : strings.noHistory));
    return;
  }
  const values = own.map((p) => p.value);
  const range = strings.range(formatValue(Math.min(...values), display), formatValue(Math.max(...values), display));
  const idle = euro ? `${range} · ${strings.euroDashed}` : range;
  setText("focus-readout", idle);
  const onHover = (date: string | null, hovered: (number | null)[]) => {
    const value = hovered[series.length - 1];
    if (!date || value === null || value === undefined) {
      setText("focus-readout", idle);
      return;
    }
    const other = euro ? hovered[0] : null;
    const shown = formatValue(value, display);
    const text =
      other !== null && other !== undefined
        ? strings.countryReadout(shown, countryName(undefined).toLowerCase(), formatValue(other, display))
        : shown;
    setText("focus-readout", strings.readout(formatFullPeriod(date, display.monthly), text));
  };
  const [width, height] = [chart.clientWidth || 600, Math.max(90, chart.clientHeight)];
  chart.replaceChildren(renderDetailChart(series, display, months, width, height, onHover));
}

/** Affiche la courbe d'une ligne. */
function focusRow(id: string): void {
  if (focusedRow()?.id === id) return;
  focusBase = baseOf(id);
  // Autre indicateur : retour à 5 ans, pour ne pas lancer un téléchargement à chaque clic.
  focusMonths = Math.min(focusMonths, USUAL_MONTHS);
  document.querySelectorAll<HTMLElement>(".map__row").forEach((row) => {
    row.classList.toggle("is-selected", row.dataset.id === id);
  });
  void renderFocus();
}

// ---------- Sorti récemment ----------

/** Regroupe une publication (même indicateur, même période, même jour) : zone euro et pays ensemble. */
function groupNews(list: News[]): News[][] {
  const groups = new Map<string, News[]>();
  for (const item of list) {
    const day = new Date(item.at * 1000).toDateString();
    const key = [item.kind, baseOf(item.id), item.date, day].join("|");
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}

/** Nombre de publications affichées. */
const NEWS_SHOWN = 4;

function codeOfSeries(id: string): string | undefined {
  return splitCountrySeries(id)?.[1] ?? /^(?:yield|spread)_([a-z]{2})$/.exec(id)?.[1];
}

function renderNews(): void {
  const list = $("desk-news");
  if (!list) return;
  const strings = t();
  const items = groupNews(news).slice(0, NEWS_SHOWN).flatMap((group) => {
    const first = group[0];
    const day = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(new Date(first.at * 1000));
    const item = el("li", "aside__item");
    const line = el("div", "aside__line");
    item.append(line);
    if (first.kind === "forecast") {
      const edition = formatPeriod(first.date, true);
      line.append(el("span", "aside__name", strings.newProjections[first.id] ?? first.id), el("span", "aside__when", day));
      item.append(el("div", "aside__values", edition));
      return [item];
    }
    const display = rowDisplay(first.id);
    if (!display || first.value === null) return [];
    // Taux directeur : la date d'effet dans le titre ; statistique : la période.
    const title = display.step
      ? strings.rateDecided(formatPeriod(first.date, false))
      : `${display.label} · ${formatPeriod(first.date, true)}${first.kind === "revised" ? ` (${strings.revised})` : ""}`;
    line.append(el("span", "aside__name", title), el("span", "aside__when", day));
    const values = el("div", "aside__values");
    // Zone euro d'abord, puis les pays dans l'ordre habituel.
    const place = (n: News) => COUNTRY_CODES.indexOf(codeOfSeries(n.id) ?? "");
    for (const entry of [...group].sort((a, b) => place(a) - place(b))) {
      if (entry.value === null) continue;
      const value = el("span", "aside__value");
      const code = codeOfSeries(entry.id);
      const alone = group.length === 1 && !code;
      if (!alone) value.append(`${countryCode(code)} `);
      value.append(el("b", "", formatValue(entry.value, display)));
      if (entry.previous !== null) {
        const before = formatValue(entry.previous, display);
        value.setAttribute(
          "data-tooltip",
          `${countryName(code)}, ${entry.kind === "revised" ? strings.revisedFrom(before) : strings.previously(before)}`,
        );
      }
      values.append(value);
    }
    item.append(values);
    return [item];
  });
  list.replaceChildren(...(items.length > 0 ? items : [el("li", "aside__empty", strings.noNews)]));
}

async function loadNews(): Promise<void> {
  try {
    news = await invoke<News[]>("get_news");
  } catch (err) {
    console.error("Nouveautés indisponibles :", err);
  }
  renderNews();
}

// ---------- Fiche pays ----------

/** Pays de comparaison de la fiche ; undefined : la zone euro (ou un pays comparé à lui-même). */
function comparedTo(): string | undefined {
  return country && compare !== country ? compare : undefined;
}

/** Pays de l'écart de taux : celui de la comparaison, sinon l'Allemagne (référence des marchés). */
function spreadPartner(): string {
  return comparedTo() ?? "de";
}

/** Courbes de la fiche : prix, activité, emploi, taux. */
function sheetCharts(): string[] {
  const suffix = country ? `_${country}` : "";
  const partner = spreadPartner();
  const rate = !country
    ? "deposit_rate"
    : country === partner
      ? `yield_${country}`
      : partner === "de"
        ? `spread_${country}`
        : `spread_${country}_${partner}`;
  return [`hicp${suffix}`, `gdp_yoy${suffix}`, `unemployment${suffix}`, rate];
}

function sheetRow(base: string): SheetRow | undefined {
  return sheet?.rows.find((row) => baseOf(row.id) === base);
}

/** « en nov. 2026 », « au T3 2026 ». */
function inPeriod(date: string): string {
  return t().inPeriod(formatFullPeriod(date, true));
}

/** Comparaison avec la zone euro ou le pays choisi (fiche d'un pays), ou fourchette des pays (zone euro). */
function comparison(row: SheetRow, display: Display): string {
  const strings = t();
  if (!row.latest) return "";
  if (row.reference !== null) {
    const other = formatValue(row.reference, display);
    const where = countryIn(comparedTo());
    return other === formatValue(row.latest.value, display) ? strings.factSame(where) : strings.factVersus(other, where);
  }
  if (!country && row.highest && row.lowest) {
    return strings.factRange(
      formatValue(row.lowest.value, display),
      countryName(row.lowest.country),
      formatValue(row.highest.value, display),
      countryName(row.highest.country),
    );
  }
  return "";
}

/** L'essentiel en quelques phrases : des faits datés, aucune interprétation. */
function sheetFacts(): string[] {
  const strings = t();
  const facts: string[] = [];
  const add = (base: string, sentence: (value: string, when: string) => string) => {
    const row = sheetRow(base);
    const display = row && rowDisplay(row.id);
    if (!row?.latest || !display) return;
    facts.push(`${sentence(formatValue(row.latest.value, display), inPeriod(row.latest.date))}${comparison(row, display)}.`);
  };
  add("hicp", strings.factInflation);
  add("gdp_yoy", strings.factGdp);
  add("unemployment", strings.factUnemployment);

  if (country) {
    const row = sheetRow("yield");
    const display = row && rowDisplay(row.id);
    if (row?.latest && display) {
      const spread = sheetRow("spread");
      const spreadDisplay = spread && rowDisplay(spread.id);
      let end = country === "de" && !comparedTo() ? strings.factBund : "";
      if (spread?.latest && spreadDisplay && spread.latest.date === row.latest.date) {
        end = strings.factSpread(
          formatValue(Math.abs(spread.latest.value), spreadDisplay),
          spread.latest.value >= 0,
          countryArticle(spreadPartner()),
        );
      }
      facts.push(`${strings.factYield(formatValue(row.latest.value, display), inPeriod(row.latest.date))}${end}.`);
    }
  } else {
    const rate = dashboard?.indicators.find((i) => i.id === "deposit_rate");
    const display = displayFor("deposit_rate");
    if (rate?.latest && display) {
      const next = dashboard?.announced;
      const day = (date: string) =>
        new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long" }).format(parsePeriod(date) ?? new Date());
      const end = next ? strings.factDepositNext(formatValue(next.value, display), day(next.effective)) : "";
      facts.push(`${strings.factDeposit(formatValue(rate.latest.value, display))}${end}.`);
    }
  }
  return facts;
}

/** Colonnes du tableau ; `hint` : infobulle de l'en-tête. */
function sheetColumns(): { name: string; hint?: string }[] {
  const strings = t();
  const common = [{ name: "" }, { name: strings.colLatest }, { name: strings.colPeriod }, { name: strings.colPrevious }];
  return country
    ? [...common, { name: countryName(comparedTo()), hint: strings.colReferenceHint(countryName(comparedTo())) }, { name: strings.colRank, hint: strings.colRankHint }]
    : [...common, { name: strings.colHighest }, { name: strings.colLowest }];
}

function sheetLines(): { cells: string[]; theme?: string; hint: string }[] {
  let theme = "";
  return (sheet?.rows ?? []).flatMap((row) => {
    const display = rowDisplay(row.id);
    if (!display) return [];
    const value = (v: number | null | undefined) => (v === null || v === undefined ? "—" : formatValue(v, display));
    const named = (c: SheetRow["highest"]) => (c ? `${countryCode(c.country)} ${value(c.value)}` : "—");
    const newTheme = row.theme !== theme;
    theme = row.theme;
    const compared = country
      ? [value(row.reference), row.rank === null ? "—" : t().rankOf(row.rank, row.compared)]
      : [named(row.highest), named(row.lowest)];
    // Taux de dépôt : la période est une date ; « 22 déc. ».
    const period = row.latest ? formatPeriod(row.latest.date, display.monthly) : "—";
    // Séries quotidiennes : la veille n'apprend rien.
    const previous = display.monthly ? value(row.previous?.value) : "—";
    return [
      {
        cells: [display.label, value(row.latest?.value), period, previous, ...compared],
        theme: newTheme ? theme : undefined,
        hint: display.hint,
      },
    ];
  });
}

/** Choix de la comparaison : zone euro, ou l'un des autres pays. */
function renderCompare(): void {
  const label = $("sheet-compare");
  const select = $("sheet-compare-select") as HTMLSelectElement | null;
  if (!label || !select) return;
  label.hidden = !country;
  label.setAttribute("data-tooltip", t().compareHint);
  setText("sheet-compare-label", t().compareTo);
  const codes = [undefined, ...COUNTRY_CODES.filter((code) => code !== country)];
  select.replaceChildren(...codes.map((code) => new Option(countryName(code), code ?? "")));
  select.value = comparedTo() ?? "";
}

function renderSheet(): void {
  renderCompare();
  // Premier lancement : un message plutôt qu'un tableau et des courbes vides.
  const filled = (sheet?.rows ?? []).some((row) => row.latest);
  $("sheet-table")?.toggleAttribute("hidden", !filled);
  $("sheet-charts")?.toggleAttribute("hidden", !filled);
  if (!filled) {
    $("sheet-facts")?.replaceChildren(el("li", "", t().sheetEmpty));
    return;
  }
  $("sheet-facts")?.replaceChildren(...sheetFacts().map((fact) => el("li", "", fact)));
  const head = el("thead", "");
  const header = el("tr", "");
  header.append(
    ...sheetColumns().map(({ name, hint }) => {
      const cell = el("th", "", name);
      cell.scope = "col";
      if (hint) cell.setAttribute("data-tooltip", hint);
      return cell;
    }),
  );
  head.append(header);
  const body = el("tbody", "");
  for (const line of sheetLines()) {
    const row = el("tr", "");
    line.cells.forEach((text, k) => {
      const cell = k === 0 ? el("th", "", text) : el("td", k === 1 ? "is-main" : "", text);
      if (k === 0) cell.setAttribute("data-tooltip", line.hint);
      row.append(cell);
    });
    body.append(row);
  }
  $("sheet-table")?.replaceChildren(head, body);
  countryHeading();
}

type LoadedChart = { id: string; display: Display; series: ChartSeries[] };

async function loadSheetCharts(): Promise<LoadedChart[]> {
  const loaded = await Promise.all(
    sheetCharts().map(async (id) => {
      const display = rowDisplay(id);
      if (!display) return [];
      try {
        const split = splitCountrySeries(id);
        const other = comparedTo();
        const reference = split && other ? `${split[0]}_${other}` : split?.[0];
        return [{ id, display, series: (await chartSeries(id, USUAL_MONTHS, reference)).series }];
      } catch (err) {
        console.error("Historique indisponible :", err);
        return [];
      }
    }),
  );
  return loaded.flat();
}

function latestText(id: string, display: Display): string {
  // Écart entre deux pays au choix : seulement dans la fiche.
  const source = dashboard?.indicators.find((i) => i.id === id) ?? sheet?.rows.find((row) => row.id === id);
  const latest = source?.latest;
  return latest ? formatValue(latest.value, display) : "—";
}

async function renderSheetCharts(): Promise<void> {
  const container = $("sheet-charts");
  if (!container) return;
  const request = ++sheetRequest;
  const charts = await loadSheetCharts();
  if (request !== sheetRequest) return;
  const plots = charts.map(({ id, display, series }) => {
    const node = el("div", "sheet__chart");
    const head = el("div", "sheet__chart-head");
    const readout = el("span", "detail__readout");
    const idle = latestText(id, display);
    readout.textContent = idle;
    head.append(el("span", "sheet__chart-title", display.label), readout);
    const plot = el("div", "sheet__plot");
    node.append(head, plot);
    const draw = () => {
      const onHover = (date: string | null, hovered: (number | null)[]) => {
        const value = hovered[series.length - 1];
        if (!date || value === null || value === undefined) {
          readout.textContent = idle;
          return;
        }
        const other = series.length > 1 ? hovered[0] : null;
        const shown = formatValue(value, display);
        const text = other === null ? shown : `${shown} · ${countryCode(comparedTo())} ${formatValue(other, display)}`;
        readout.textContent = t().readout(formatFullPeriod(date, display.monthly), text);
      };
      plot.replaceChildren(
        renderDetailChart(series, display, USUAL_MONTHS, plot.clientWidth || 300, Math.max(120, plot.clientHeight), onHover),
      );
    };
    return { node, draw };
  });
  container.replaceChildren(...plots.map((plot) => plot.node));
  plots.forEach((plot) => plot.draw()); // une fois en place : dimensions connues
}

async function loadSheet(): Promise<void> {
  const [asked, other] = [country, comparedTo()];
  try {
    const view = await invoke<SheetView>("get_sheet", { country: asked ?? null, compare: other ?? null });
    if (asked !== country || other !== comparedTo()) return;
    sheet = view;
  } catch (err) {
    console.error("Fiche indisponible :", err);
    return;
  }
  renderSheet();
  await renderSheetCharts();
}

// ---------- Exports ----------

function mapImage(): MapImage | null {
  if (!map || map.rows.length === 0) return null;
  let theme = "";
  const rows = map.rows.flatMap((row) => {
    const display = rowDisplay(row.id);
    if (!display) return [];
    const first = row.theme !== theme;
    theme = row.theme;
    const cells = row.cells.map((cell) => ({
      text: cellText(cell, display),
      span: cell.span,
      rank: cell.value === null || cell.rank === null ? null : rankClass(cell.rank),
    }));
    // Une image circule sans infobulle : l'unité fait partie du nom.
    const unit = display.kind === "rate" ? ", %" : display.kind === "bp" ? `, ${t().bpUnit}` : "";
    return [{ label: `${display.label}${unit}`, theme: first ? (t().themes[theme] ?? theme) : undefined, cells }];
  });
  return {
    title: t().mapTitle(countryName(country)),
    subtitle: t().mapSubtitle,
    columns: mapColumns(map.months),
    rows,
    legend: t().mapLegend(partial),
    source: t().mapSource,
  };
}

async function sheetPage(): Promise<SheetPage | null> {
  if (!sheet) return null;
  const strings = t();
  const charts = await loadSheetCharts();
  return {
    title: countryName(country),
    subtitle: strings.sheetSubtitle,
    facts: sheetFacts(),
    columns: sheetColumns().map((column) => column.name),
    rows: sheetLines(),
    charts: charts.map(({ id, display, series }) => ({ title: display.label, value: latestText(id, display), display, series })),
    note: country ? strings.sheetNote(comparedTo() ? countryName(compare) : countryName(undefined).toLowerCase()) : "",
    source: strings.sheetSource,
  };
}

async function runExport(action: "copy" | "save"): Promise<void> {
  if (!EXPORTED.includes(tab) || (tab === "calendar" && !briefOpen())) return;
  const button = $(action === "copy" ? "desk-copy" : "desk-save");
  if (!button || button.dataset.busy) return;
  const strings = t();
  button.dataset.busy = "1";
  button.textContent = action === "copy" ? strings.copying : strings.exporting;
  try {
    if (tab === "map") {
      const image = mapImage();
      if (!image) throw new Error(strings.mapEmpty);
      const png = await renderMapImage(image);
      if (action === "copy") await copyPng(png);
      else await savePng(png, "map", "landscape");
    } else if (tab === "journal" || tab === "taylor" || tab === "europe" || tab === "simulator" || tab === "banks" || tab === "debt" || tab === "time" || tab === "today" || tab === "calendar") {
      const draw = { today: todayPng, calendar: briefPng, journal: journalPng, taylor: taylorPng, europe: europePng, simulator: simulatorPng, banks: banksPng, debt: debtPng, time: timePng }[tab];
      const png = await draw();
      if (!png) throw new Error(tab === "journal" ? strings.journalEmpty : strings.mapEmpty);
      if (action === "copy") await copyPng(png);
      else await savePng(png, tab, "landscape");
    } else {
      const page = await sheetPage();
      if (!page) throw new Error(strings.mapEmpty);
      if (action === "copy") await copyPng(await renderSheetPage(page, "png"));
      else await saveSheetPdf(await renderSheetPage(page, "jpeg"), country);
    }
    button.textContent = action === "copy" ? strings.copied : strings.exported;
  } catch (err) {
    console.error("Export impossible :", err);
    button.textContent = action === "copy" ? strings.copyFailed : strings.exportFailed;
    button.setAttribute("data-tooltip", String(err));
  }
  window.setTimeout(() => {
    delete button.dataset.busy;
    renderButtons();
  }, 2500);
}

// ---------- Fenêtre ----------

function renderButtons(): void {
  const strings = t();
  const copy = $("desk-copy");
  const save = $("desk-save");
  // Calendrier : seule la fiche d'une publication s'exporte.
  const exported = EXPORTED.includes(tab) && (tab !== "calendar" || briefOpen());
  for (const button of [copy, save]) button?.toggleAttribute("hidden", !exported);
  if (copy && !copy.dataset.busy) {
    copy.textContent = strings.deskCopy;
    copy.setAttribute("data-tooltip", keys("C"));
  }
  if (save && !save.dataset.busy) {
    save.textContent = tab === "sheet" ? strings.savePdf : strings.saveImage;
    save.setAttribute("data-tooltip", strings.saveFolder(keys("E")));
  }
}

function renderCountries(): void {
  const focused = (document.activeElement as HTMLElement | null)?.dataset.country;
  const chips = [undefined, ...COUNTRY_CODES].map((code) => {
    const chip = el("button", "chip", countryName(code));
    chip.type = "button";
    chip.dataset.country = code ?? "";
    chip.setAttribute("aria-pressed", String(code === country));
    return chip;
  });
  const nav = $("desk-countries");
  nav?.replaceChildren(...chips);
  nav?.setAttribute("aria-label", t().countriesSwitch);
  if (focused !== undefined) chips.find((chip) => chip.dataset.country === focused)?.focus();
}

function renderStatus(view: DashboardView): void {
  const status = $("desk-status");
  if (!status) return;
  const strings = t();
  const update = view.updatedAt ? formatUpdate(view.updatedAt) : null;
  status.textContent = view.refreshing
    ? strings.refreshing
    : view.error
      ? update
        ? strings.offlineSince(update.text, update.today)
        : strings.partialData
      : update
        ? strings.updated(update.text, update.today)
        : strings.loadingData;
  if (view.error) status.setAttribute("data-tooltip", view.error);
  else status.removeAttribute("data-tooltip");
  $("desk-refresh")?.classList.toggle("is-spinning", view.refreshing);
}

/** Textes fixes, dans la langue de Glaux. */
function renderTexts(): void {
  const strings = t();
  $("desk-menu")?.replaceChildren(
    ...MENU.flatMap(({ group, tabs }) => [
      el("p", "desk__group", group ? td().groups[group] : ""),
      ...tabs.map((name) => {
        const k = NUMBERED.indexOf(name);
        const button = el("button", "", td().screens[name]);
        button.type = "button";
        button.dataset.tab = name;
        if (k < 10) button.setAttribute("data-tooltip", keys(String((k + 1) % 10)));
        return button;
      }),
    ]),
  );
  document.querySelectorAll<HTMLButtonElement>("#desk-view button").forEach((button) => {
    button.textContent = td().countryViews[button.dataset.view ?? ""];
  });
  $("desk-nav")?.setAttribute("aria-label", td().menu);
  $("desk-theme")?.setAttribute("aria-label", td().appearance);
  renderTheme();
  setText("news-title", td().justOut);
  setText("desk-understand", td().helpTitle);
  $("desk-understand")?.setAttribute("data-tooltip", keys("F"));
  const periods: Record<string, string> = {
    12: strings.oneYear,
    60: strings.fiveYears,
    120: strings.tenYears,
    1200: strings.maxPeriod,
  };
  document.querySelectorAll<HTMLButtonElement>("#focus-periods button").forEach((button) => {
    button.textContent = periods[button.dataset.months ?? ""] ?? "";
  });
  $("focus-periods")?.setAttribute("aria-label", strings.periodAria);
  const refresh = $("desk-refresh");
  refresh?.setAttribute("aria-label", strings.refresh);
  refresh?.setAttribute("data-tooltip", strings.refreshHint(keys("R")));
}

function renderTheme(): void {
  document.querySelectorAll<HTMLButtonElement>("#desk-theme button").forEach((button) => {
    const choice = button.dataset.themeChoice as Theme;
    button.textContent = choice === "dark" ? td().dark : td().light;
    button.classList.toggle("is-active", choice === theme());
    button.setAttribute("aria-pressed", String(choice === theme()));
  });
}

function showTab(): void {
  showScreen(tab);
  for (const name of TABS) {
    const view = $(`view-${name}`);
    view?.toggleAttribute("hidden", tab !== name);
    view?.setAttribute("aria-label", td().screens[name]);
  }
  $("desk-choices")?.toggleAttribute("hidden", tab !== "map" && tab !== "sheet");
  document.querySelectorAll<HTMLButtonElement>("#desk-view button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === tab);
    button.setAttribute("aria-pressed", String(button.dataset.view === tab));
  });
  const entry = tab === "sheet" ? "map" : tab;
  document.querySelectorAll<HTMLButtonElement>("#desk-menu button").forEach((button) => {
    if (button.dataset.tab === entry) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  // Leur nom, en attendant la phrase que chaque écran écrit avec ses chiffres.
  if (tab === "map" || tab === "sheet") setHeading(tab, countryName(country));
  if (tab === "taylor" || tab === "journal") setHeading(tab, td().screens[tab]);
  renderButtons();
  helpFor(tab);
}

/** Recharge l'onglet affiché. */
function refreshView(): void {
  showTab();
  const loaders: Record<Tab, () => unknown> = {
    today: loadToday,
    time: loadTime,
    press: loadPress,
    calendar: loadCalendar,
    banks: loadBanks,
    europe: loadEurope,
    simulator: loadSimulator,
    map: loadMap,
    sheet: loadSheet,
    taylor: loadTaylor,
    debt: loadDebt,
    journal: loadJournal,
    sources: loadSources,
  };
  void loaders[tab]();
}

function chooseTab(next: Tab): void {
  if (next === tab) return;
  tab = next;
  keep("glaux.desk.screen", tab);
  if (tab === "map" || tab === "sheet") {
    countryView = tab;
    keep("glaux.desk.view", tab);
    // Pays choisi sur la carte ou dans la dette ; un pays que Glaux ne suit pas ici est ignoré.
    const chosen = place();
    const next = chosen === "" ? undefined : (COUNTRY_CODES.find((code) => code === chosen) ?? country);
    if (next !== country) [country, map, sheet] = [next, null, null];
    renderCountries();
  }
  $(`view-${tab}`)?.scrollTo(0, 0);
  refreshView();
}

function chooseCountry(code: string | undefined): void {
  if (code === country) return;
  country = code;
  choosePlace(code);
  // Ne pas titrer un pays avec les chiffres du précédent.
  map = null;
  sheet = null;
  renderCountries();
  refreshView();
}

function render(view: DashboardView): void {
  dashboard = view;
  setAnnounced(view.announced ?? null);
  const languageChanged = setLang(view.language);
  if (languageChanged) renderTexts();
  renderStatus(view);
  if (view.refreshing && !languageChanged) return; // mêmes données : seul le statut change
  renderCountries();
  void loadNews();
  refreshView();
}

function refreshNow(): void {
  // Actualités et données de l'écran affiché : Rust ne redemande que ce qui a vieilli.
  const own = { today: [press, components, outlook], press: [press], calendar: [outlook, components, banks], banks: [banks], europe: [europe, timeline], simulator: [components], debt: [debt], time: [timeline] };
  for (const source of own[tab as keyof typeof own] ?? []) void source.load(() => undefined, true).then(refreshView);
  invoke("refresh_now").catch((err) => console.error("Actualisation impossible :", err));
}

/** ↑ ↓ : ligne précédente ou suivante de la carte. */
function moveFocus(step: -1 | 1): void {
  const rows = [...document.querySelectorAll<HTMLElement>(".map__row")];
  const index = rows.findIndex((row) => row.classList.contains("is-selected"));
  const next = rows[Math.min(rows.length - 1, Math.max(0, index + step))];
  if (!next?.dataset.id) return;
  focusRow(next.dataset.id);
  next.scrollIntoView({ block: "nearest" });
}

function listenToUser(): void {
  $("desk-menu")?.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-tab]");
    if (button) openTab(button.dataset.tab ?? "");
  });
  $("desk-theme")?.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-theme-choice]");
    if (!button) return;
    setTheme(button.dataset.themeChoice as Theme);
    renderTheme();
  });
  window.addEventListener("storage", renderTheme); // choix fait dans une autre fenêtre
  $("desk-countries")?.addEventListener("click", (event) => {
    const chip = (event.target as Element | null)?.closest<HTMLElement>(".chip");
    if (chip) chooseCountry(chip.dataset.country || undefined);
  });
  $("desk-view")?.addEventListener("click", (event) => {
    const view = (event.target as Element | null)?.closest<HTMLElement>("[data-view]")?.dataset.view;
    if (view === "map" || view === "sheet") chooseTab(view);
  });
  $("sheet-compare-select")?.addEventListener("change", (event) => {
    const value = (event.target as HTMLSelectElement).value;
    compare = COUNTRY_CODES.find((code) => code === value);
    keep("glaux.desk.compare", compare ?? "");
    void loadSheet();
  });
  $("map")?.addEventListener("click", (event) => {
    const row = (event.target as Element | null)?.closest<HTMLElement>(".map__row");
    if (row?.dataset.id) focusRow(row.dataset.id);
  });
  $("focus-periods")?.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-months]");
    if (!button) return;
    focusMonths = Number(button.dataset.months) || USUAL_MONTHS;
    void renderFocus();
  });
  $("desk-refresh")?.addEventListener("click", refreshNow);
  $("desk-copy")?.addEventListener("click", () => void runExport("copy"));
  $("desk-save")?.addEventListener("click", () => void runExport("save"));

  window.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (tab === "map" && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      moveFocus(event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (event.key === "Enter" && target?.classList.contains("map__row") && target.dataset.id) {
      focusRow(target.dataset.id);
      return;
    }
    if (!(IS_MAC ? event.metaKey : event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    // Dans un champ du journal, ⌘C copie le texte sélectionné, pas l'image.
    if (key === "c" && (target?.matches("input[type='text'], textarea") || !EXPORTED.includes(tab))) return;
    const actions: Record<string, () => unknown> = {
      r: refreshNow, // et pas de rechargement de la page
      c: () => void runExport("copy"),
      e: () => void runExport("save"),
      t: () => openTab("time"),
      f: openHelp,
    };
    // Rang de la touche plutôt que son caractère : « & » pour le 1 d'un clavier français.
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code)?.[1];
    const screen = digit === undefined ? undefined : NUMBERED[(Number(digit) + 9) % 10];
    const action = screen ? () => openTab(screen) : actions[key];
    if (!action) return;
    event.preventDefault();
    action();
  });

  // Les courbes suivent la taille de la fenêtre.
  let timer: number | undefined;
  window.addEventListener("resize", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const resize: Partial<Record<Tab, () => unknown>> = {
        today: resizeToday,
        time: resizeTime,
        calendar: resizeCalendar,
        banks: resizeBanks,
        europe: resizeEurope,
        simulator: resizeSimulator,
        debt: resizeDebt,
        map: renderFocus,
        sheet: renderSheetCharts,
        taylor: renderTaylorChart,
      };
      void resize[tab]?.();
    }, 80);
  });
  // Retour sur la fenêtre un autre jour : comptes à rebours à jour.
  window.addEventListener("focus", () => {
    if (tab === "calendar") loadCalendar();
  });
  // Actualités à jour sans rien faire : fenêtre laissée ouverte, ou retour dessus.
  window.addEventListener("focus", refreshPress);
  window.setInterval(refreshPress, PRESS_CHECK_MS);
}

/** Entre deux vérifications des actualités ; Rust ne relit les flux qu'après une demi-heure. */
const PRESS_CHECK_MS = 10 * 60_000;

function refreshPress(): void {
  if (tab !== "today" && tab !== "press") return;
  const known = press.value?.at;
  void press.load(() => {
    // Liste redessinée seulement si les flux ont été relus : un clic en cours n'est pas perdu.
    if (press.value?.at === known) return;
    if (tab === "today") refreshTodayPress();
    if (tab === "press") loadPress();
  });
}

/** Écran demandé par le menu, un raccourci ou un lien ; ignoré s'il est absent (démo web). */
function openTab(name: string): void {
  const next = NUMBERED.find((known) => known === name);
  const button = document.querySelector<HTMLElement>(`#desk-menu [data-tab="${next}"]`);
  if (next === "calendar") closeBrief();
  if (next && button?.offsetParent) chooseTab(next === "map" ? countryView : next);
}

async function start(): Promise<void> {
  setupTheme();
  renderTexts();
  setupTooltips();
  setupJournal(rowDisplay);
  setupTaylor();
  setupToday(rowDisplay, () => dashboard, openTab, (kind) => {
    openTab("calendar");
    openBrief(kind);
  });
  setupPress();
  setupHelp((name) => {
    openTab(name);
    // Fenêtre étroite : le volet cacherait l'écran demandé.
    if (window.innerWidth < 1100) closeHelp();
  });
  setupTime((month) => {
    showEuropeAt(month);
    openTab("europe");
  });
  setupCalendar(() => dashboard);
  setupBrief({
    dashboard: () => dashboard,
    display: rowDisplay,
    write: (series, period) => {
      askForecast(series, period);
      openTab("journal");
    },
    changed: () => {
      if (tab !== "calendar") return;
      loadCalendar();
      renderButtons();
    },
  });
  setupBanks();
  setupDebt();
  setupEurope();
  setupSimulator(() => dashboard);
  listenToUser();
  await listen<DashboardView>("dashboard-updated", (event) => render(event.payload));
  render(await invoke<DashboardView>("get_dashboard"));
}

window.addEventListener("DOMContentLoaded", () => {
  start().catch((err) => console.error("Démarrage de la fenêtre impossible :", err));
});
