// Onglet « Mes prévisions » de la fenêtre « Conjoncture » : écrire une prévision datée, puis la
// comparer au chiffre publié. Règles et bilan : src-tauri/src/journal.rs.

import { invoke } from "@tauri-apps/api/core";

import { renderJournalImage, type JournalImage } from "./desk-export";
import { formatFullPeriod, formatNumber, formatValue } from "./format";
import { t } from "./i18n";
import { td } from "./i18n-desk";
import { COUNTRY_CODES, countryCode, countryName, type Display } from "./indicators";
import type { JournalChoice, JournalEntry, JournalView, Observation } from "./types";

/** Lignes de l'image exportée : au-delà, les plus récentes, et l'image le dit. */
const IMAGE_ROWS = 14;
/** En dessous, le bilan ne prouve rien : c'est écrit à côté. */
const ENOUGH = 10;

let journal: JournalView | null = null;
/** Prévision à écrire, demandée par la fiche d'une publication : zone euro, indicateur, période. */
let asked: { series: string; period: string } | null = null;
let displayOf: (id: string) => Display | undefined = () => undefined;

const $ = (id: string) => document.getElementById(id);
const input = (id: string) => $(id) as HTMLInputElement | null;
const select = (id: string) => $(id) as HTMLSelectElement | null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

// ---------- Textes d'une prévision ----------

const isDecision = (series: string) => series === "deposit_rate";

/** « déc. 2026 », « T4 2026 », « 4 févr. 2027 » (jour de décision de la BCE). */
function periodText(series: string, period: string): string {
  return formatFullPeriod(period, !isDecision(series));
}

function countryOf(series: string): string | undefined {
  return COUNTRY_CODES.find((code) => series.endsWith(`_${code}`));
}

/** « 3,7 % (nov. 2026) » : la date dépend de la série (jour pour un taux, mois sinon). */
function knownText(known: Observation, display: Display): string {
  const daily = /^\d{4}-\d{2}-\d{2}$/.test(known.date);
  return `${formatValue(known.value, display)} (${formatFullPeriod(known.date, !daily)})`;
}

type Line = { name: string; period: string; cells: string[]; closer: boolean | null };

function lineOf(entry: JournalEntry): Line | null {
  const display = displayOf(entry.series);
  if (!display) return null;
  const { actual, known, value } = entry;
  const gap = actual && value - actual.value;
  return {
    name: `${display.label} · ${countryName(countryOf(entry.series))}`,
    period: periodText(entry.series, entry.period),
    cells: [
      formatValue(value, display),
      formatValue(known.value, display),
      actual ? formatValue(actual.value, display) : "—",
      gap === null ? "—" : t().points(formatNumber(gap, display.decimals, true)),
      formatFullPeriod(entry.made, false),
    ],
    closer: actual && Math.abs(value - actual.value) < Math.abs(known.value - actual.value) - 1e-9,
  };
}

// ---------- Bilan ----------

function scoreText(): { main: string; detail: string } {
  const strings = t();
  const score = journal?.score;
  const waiting = (journal?.entries ?? []).filter((entry) => !entry.actual).length;
  if (!score) return { main: strings.journalWaiting(waiting), detail: strings.journalNoScore };
  const points = (value: number) => strings.points(formatNumber(value, 2));
  const detail = [strings.journalErrors(points(score.error), points(score.knownError))];
  if (score.checked < ENOUGH) detail.push(strings.journalFew);
  return { main: strings.journalScore(score.closer, score.checked, score.ties), detail: detail.join(" ") };
}

// ---------- Formulaire ----------

function choicesOf(country: string): JournalChoice[] {
  return (journal?.choices ?? []).filter((choice) => (choice.country ?? "") === country);
}

function chosen(): JournalChoice | undefined {
  return journal?.choices.find((choice) => choice.series === select("journal-series")?.value);
}

/** Remplit une liste en gardant le choix en cours s'il existe encore. */
function fill(list: HTMLSelectElement | null, options: [value: string, text: string][], wanted?: string): void {
  if (!list) return;
  const current = wanted ?? list.value;
  list.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  if (options.some(([value]) => value === current)) list.value = current;
}

/** Même indicateur d'un pays à l'autre : « hicp » et « hicp_fr ». */
const baseOf = (series: string) => series.replace(/_[a-z]{2}$/, "").replace("yield_10y", "yield");

function renderForm(): void {
  const strings = t();
  const country = select("journal-country");
  const codes = [undefined, ...COUNTRY_CODES].filter((code) => choicesOf(code ?? "").length > 0);
  fill(country, codes.map((code) => [code ?? "", countryName(code)]));
  const choices = choicesOf(country?.value ?? "");
  const before = select("journal-series")?.value ?? "";
  const same = choices.find((choice) => baseOf(choice.series) === baseOf(before))?.series;
  fill(
    select("journal-series"),
    choices.map((choice) => [choice.series, displayOf(choice.series)?.label ?? choice.series]),
    same,
  );
  const choice = chosen();
  const periods = choice?.periods ?? [];
  fill(select("journal-period"), periods.map((period) => [period, periodText(choice?.series ?? "", period)]));
  const display = choice && displayOf(choice.series);
  const known = $("journal-known");
  if (known) known.textContent = choice && display ? strings.journalKnown(knownText(choice.latest, display)) : "";
  const label = $("journal-period-label");
  if (label) label.textContent = isDecision(choice?.series ?? "") ? strings.journalDecision : strings.colPeriod;
  const hint = $("journal-average");
  if (hint) hint.hidden = !choice?.series.startsWith("yield");
  input("journal-save")?.toggleAttribute("disabled", !choice);
}

/** « 3,4 », « 3.4 % », « −0,2 » → nombre arrondi comme l'indicateur ; NaN si illisible. */
function typedValue(display: Display): number {
  const text = (input("journal-value")?.value ?? "").replace(/[\s%\u00a0\u202f]/g, "").replace("\u2212", "-").replace(",", ".");
  return /^[+-]?\d+(\.\d+)?$/.test(text) ? Number(Number(text).toFixed(display.decimals)) : Number.NaN;
}

function say(text: string, failed = false): void {
  const message = $("journal-message");
  if (!message) return;
  message.textContent = text;
  message.classList.toggle("is-warning", failed);
}

async function submit(): Promise<void> {
  const strings = t();
  const choice = chosen();
  const display = choice && displayOf(choice.series);
  const period = select("journal-period")?.value;
  if (!choice || !display || !period) return;
  const value = typedValue(display);
  if (Number.isNaN(value)) {
    say(strings.journalBadValue, true);
    input("journal-value")?.focus();
    return;
  }
  const reason = ($("journal-reason") as HTMLTextAreaElement | null)?.value ?? "";
  try {
    journal = await invoke<JournalView>("add_forecast", { series: choice.series, period, value, reason });
  } catch (err) {
    console.error("Prévision refusée :", err);
    say(String(err) === "stale" ? strings.journalStale : strings.journalFailed(String(err)), true);
    return;
  }
  for (const id of ["journal-value", "journal-reason"]) {
    const field = $(id) as HTMLInputElement | HTMLTextAreaElement | null;
    if (field) field.value = "";
  }
  render();
  say(strings.journalSaved);
}

// ---------- Tableau ----------

function columns(): { name: string; hint?: string }[] {
  const strings = t();
  return [
    { name: strings.colPeriod },
    { name: strings.journalColValue },
    { name: strings.journalColKnown, hint: strings.journalColKnownHint },
    { name: strings.journalColActual, hint: strings.journalColActualHint },
    { name: strings.journalColGap, hint: strings.journalColGapHint },
    { name: strings.journalColMade },
  ];
}

function rowOf(entry: JournalEntry): HTMLElement[] {
  const strings = t();
  const line = lineOf(entry);
  if (!line) return [];
  const row = el("tr", "journal__row");
  const name = el("th", "", line.name);
  name.scope = "row";
  if (entry.reason) name.append(el("span", "journal__reason", entry.reason));
  // Petite fenêtre : la date passe sous le nom, sa colonne est masquée (desk.css).
  name.append(el("span", "journal__reason journal__made", `${strings.journalColMade} ${line.cells[line.cells.length - 1]}`));
  row.append(name, el("td", "", line.period));
  line.cells.forEach((text, k) => {
    const cell = el("td", k === 0 ? "is-main" : "", text);
    if (k === 3 && line.closer !== null) {
      cell.classList.toggle("is-closer", line.closer);
      cell.setAttribute("data-tooltip", line.closer ? strings.journalCloser : strings.journalNotCloser);
    }
    row.append(cell);
  });
  const last = el("td", "journal__remove");
  if (journal?.removable.includes(entry.id)) {
    const button = el("button", "link-button", "×");
    button.type = "button";
    button.dataset.remove = String(entry.id);
    button.setAttribute("aria-label", strings.journalRemove);
    button.setAttribute("data-tooltip", strings.journalRemove);
    last.append(button);
  }
  row.append(last);
  return [row];
}

function renderTable(): void {
  const table = $("journal-table");
  const entries = journal?.entries ?? [];
  const empty = $("journal-empty");
  if (empty) {
    empty.hidden = entries.length > 0;
    empty.textContent = t().journalEmpty;
  }
  $("journal-score")?.toggleAttribute("hidden", entries.length === 0);
  table?.toggleAttribute("hidden", entries.length === 0);
  const { main, detail } = scoreText();
  $("journal-score")?.replaceChildren(el("strong", "", main), el("span", "", detail));
  const head = el("thead", "");
  const header = el("tr", "");
  header.append(
    ...[{ name: "" }, ...columns(), { name: "" }].map(({ name, hint }: { name: string; hint?: string }) => {
      const cell = el("th", "", name);
      if (hint) cell.setAttribute("data-tooltip", hint);
      return cell;
    }),
  );
  head.append(header);
  const body = el("tbody", "");
  body.append(...entries.flatMap(rowOf));
  table?.replaceChildren(head, body);
}

function render(): void {
  const strings = t();
  const texts: Record<string, string> = {
    "journal-title": strings.journalNew,
    "journal-country-label": strings.journalCountry,
    "journal-series-label": strings.journalSeries,
    "journal-value-label": strings.journalValue,
    "journal-reason-label": strings.journalReason,
    "journal-average": strings.journalAverage,
    "journal-rules": strings.journalRules,
    "journal-save": strings.journalSave,
  };
  for (const [id, text] of Object.entries(texts)) {
    const node = $(id);
    if (node) node.textContent = text;
  }
  const reason = $("journal-reason") as HTMLTextAreaElement | null;
  if (reason) reason.placeholder = strings.journalReasonPlaceholder;
  renderForm();
  renderTable();
}

export async function loadJournal(): Promise<void> {
  try {
    journal = await invoke<JournalView>("get_journal");
  } catch (err) {
    console.error("Journal indisponible :", err);
    say(t().journalFailed(String(err)), true);
  }
  render();
  fillAsked();
}

/** Remplit le formulaire avec la prévision demandée, si elle est encore possible. */
function fillAsked(): void {
  const [wanted, country, series, period] = [asked, select("journal-country"), select("journal-series"), select("journal-period")];
  if (!wanted || !country || !series || !period || !journal) return;
  asked = null;
  country.value = "";
  renderForm();
  series.value = wanted.series;
  renderForm();
  period.value = wanted.period;
  input("journal-value")?.focus();
}

export function askForecast(series: string, period: string): void {
  asked = { series, period };
}

async function remove(id: number): Promise<void> {
  try {
    journal = await invoke<JournalView>("remove_forecast", { id });
    say("");
  } catch (err) {
    say(t().journalFailed(String(err)), true);
  }
  render();
}

export function setupJournal(display: (id: string) => Display | undefined): void {
  displayOf = display;
  $("journal-country")?.addEventListener("change", renderForm);
  $("journal-series")?.addEventListener("change", renderForm);
  $("journal-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });
  $("journal-form")?.addEventListener("input", () => say(""));
  $("journal-table")?.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-remove]");
    if (button) void remove(Number(button.dataset.remove));
  });
}

/** Image du bilan, toutes prévisions comprises (les plus récentes si la liste est longue). */
export async function journalPng(): Promise<Uint8Array | null> {
  const entries = journal?.entries ?? [];
  if (entries.length === 0) return null;
  const strings = t();
  const { main, detail } = scoreText();
  const image: JournalImage = {
    title: td().screens.journal,
    score: main,
    detail,
    columns: columns().map((column) => column.name),
    rows: entries.slice(0, IMAGE_ROWS).flatMap((entry) => {
      const line = lineOf(entry);
      const code = countryCode(countryOf(entry.series));
      const label = displayOf(entry.series)?.label ?? "";
      return line ? [{ name: `${label} · ${code}`, cells: [line.period, ...line.cells], closer: line.closer }] : [];
    }),
    note: entries.length > IMAGE_ROWS ? strings.journalShown(IMAGE_ROWS, entries.length) : "",
    source: strings.journalSource,
  };
  return renderJournalImage(image);
}
