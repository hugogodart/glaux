// Écran « Banques centrales » : taux directeurs de 16 banques centrales (BRI), courbe de la banque
// choisie face à la BCE, et réaction des taux de marché aux décisions de la BCE. Calculs de Rust
// (central_banks.rs).

import { COLORS, niceScale, renderDetailChart, screenColor, type ChartSeries } from "./chart";
import { renderBanksImage } from "./desk-export";
import { isShown, setHeading } from "./desk-heading";
import { banks } from "./desk-source";
import { $, el, keep, load, setText, svg } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent, parsePeriod } from "./format";
import { td } from "./i18n-desk";
import type { Display } from "./indicators";
import type { Bank, Reaction } from "./types";

const ECB = "XM";
/** Mêmes couleurs que le reste de la fenêtre : orange vers le haut, bleu vers le bas. */
const [UP, DOWN, HOLD] = [COLORS.energie, COLORS.services, COLORS.gris];
/** Chiffre de la BRI plus vieux que ça : sa date est écrite à côté du nom. */
const STALE_DAYS = 45;
const YEARS = 10;
const DAY_MS = 86_400_000;

type Maturity = "two" | "ten";

let chosen = load("glaux.banks.bank") ?? "US";
let maturity: Maturity = load("glaux.banks.maturity") === "ten" ? "ten" : "two";

const iso = (date: Date) => date.toISOString().slice(0, 10);
const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const list = () => banks.value?.banks ?? [];
const reactions = () => banks.value?.reactions.items ?? [];
/** Dernier jour connu, toutes banques confondues. */
const latestDay = () => list().reduce((last, b) => (b.until > last ? b.until : last), "");

function monthsBefore(day: string, months: number): string {
  const date = new Date(time(day));
  const wanted = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(wanted, last));
  return iso(date);
}

function rateOn(bank: Bank, day: string): number | null {
  let value: number | null = null;
  for (const [from, rate] of bank.changes) {
    if (from > day) break;
    value = rate;
  }
  return value;
}

const current = (bank: Bank) => bank.changes[bank.changes.length - 1][1];
/** Écart en points entre le taux du jour et celui d'il y a `months` mois. */
function moveSince(bank: Bank, months: number): number {
  const before = rateOn(bank, monthsBefore(latestDay(), months));
  return before === null ? 0 : current(bank) - before;
}
/** Dernier changement (null : aucun dans les données). */
function lastStep(bank: Bank): { day: string; points: number } | null {
  const n = bank.changes.length;
  return n < 2 ? null : { day: bank.changes[n - 1][0], points: (bank.changes[n - 1][1] - bank.changes[n - 2][1]) * 100 };
}

const direction = (value: number) => (value > 1e-9 ? UP : value < -1e-9 ? DOWN : HOLD);
const basis = (value: number, decimals = 0) => td().basisPoints(formatNumber(value, decimals, true));
const rateText = (value: number) => formatPercent(value, 2);

function titleText(): string {
  const known = list();
  if (known.length < 2) return td().screens.banks;
  const moves = known.map((bank) => moveSince(bank, 3));
  return td().banksTitle(moves.filter((m) => m > 1e-9).length, moves.filter((m) => m < -1e-9).length, known.length);
}

function subText(): string {
  const last = reactions()[reactions().length - 1];
  const usual = banks.value?.reactions.ordinary.two;
  if (!last || last.change === null || usual === undefined) return "";
  return td().banksSub(formatFullPeriod(last.date, false), last.change, formatNumber(last.two, 0, true), formatNumber(usual, 0));
}

// ---------- Tableau ----------

type Line = { bank: Bank; name: string; rate: string; step: string; day: string; year: string; color: string; stale: string };

function lines(): Line[] {
  const texts = td();
  const limit = time(latestDay()) - STALE_DAYS * DAY_MS;
  return list().map((bank) => {
    const step = lastStep(bank);
    return {
      bank,
      name: texts.banks[bank.code] ?? bank.code,
      rate: rateText(current(bank)),
      step: step ? basis(step.points) : "—",
      day: step ? formatFullPeriod(step.day, false) : "",
      year: formatNumber(moveSince(bank, 12), 2, true),
      color: direction(step?.points ?? 0),
      stale: time(bank.until) < limit ? texts.dataUntil(formatFullPeriod(bank.until, false)) : "",
    };
  });
}

function renderTable(): void {
  const texts = td();
  const head = el("tr", "", ...texts.banksHead.map((name) => el("th", "", name)));
  const body = lines().map((line) => {
    const pick = el("button", "banks__name", line.name);
    pick.type = "button";
    pick.setAttribute("data-tooltip", texts.bankRates[line.bank.code] ?? "");
    pick.setAttribute("aria-pressed", String(line.bank.code === chosen));
    const name = el("th", "", pick, ...(line.stale ? [el("span", "soft", ` ${line.stale}`)] : []));
    name.scope = "row";
    const step = el("span", "key", line.step);
    step.style.setProperty("--key", screenColor(line.color));
    const row = el("tr", line.bank.code === chosen ? "is-selected" : "", name, el("td", "is-main", line.rate), el("td", "", step), el("td", "", line.day), el("td", "", line.year));
    row.dataset.code = line.bank.code;
    return row;
  });
  $("banks-table")?.replaceChildren(el("thead", "", head), el("tbody", "", ...body));
}

// ---------- Courbe de la banque choisie ----------

const RATE: Display = { label: "", hint: "", explanation: "", kind: "rate", decimals: 2, monthly: false, step: true };

/** Un point par semaine : les taux ne changent que quelques fois par an. */
function weekly(bank: Bank, from: number, to: number): ChartSeries["points"] {
  const points = [];
  for (let t = from; t <= to; t += 7 * DAY_MS) {
    const date = iso(new Date(t));
    // Rien n'est supposé après le dernier jour connu de cette banque.
    const value = date > bank.until && t < to ? null : rateOn(bank, date);
    if (value !== null) points.push({ date, value });
  }
  return points;
}

function chosenSeries(): { bank: Bank; series: ChartSeries[] } | null {
  const bank = list().find((b) => b.code === chosen) ?? list()[0];
  if (!bank) return null;
  const to = time(latestDay());
  const from = to - Math.floor((YEARS * 365.25) / 7) * 7 * DAY_MS;
  const ecb = list().find((b) => b.code === ECB);
  const series: ChartSeries[] = [{ points: weekly(bank, from, to), color: COLORS.accent }];
  if (ecb && bank !== ecb) series.unshift({ points: weekly(ecb, from, to), color: COLORS.gris, dashed: true });
  return { bank, series };
}

function renderRate(): void {
  const node = $("banks-chart");
  const drawn = chosenSeries();
  if (!node || !drawn) return;
  const texts = td();
  const { bank, series } = drawn;
  setText("banks-chart-title", texts.banks[bank.code] ?? bank.code);
  const idle = [texts.bankRates[bank.code], series.length > 1 ? texts.ecbDashed : ""].filter(Boolean).join(", ");
  setText("banks-chart-readout", idle);
  const onHover = (date: string | null, values: (number | null)[]) => {
    const value = values[series.length - 1];
    const ecb = series.length > 1 ? values[0] : null;
    if (!date || typeof value !== "number") return setText("banks-chart-readout", idle);
    const compared = typeof ecb === "number" ? ` (${texts.banks[ECB]} ${rateText(ecb)})` : "";
    setText("banks-chart-readout", `${formatFullPeriod(date, false)} : ${rateText(value)}${compared}`);
  };
  node.replaceChildren(renderDetailChart(series, RATE, YEARS * 12, node.clientWidth || 400, Math.max(150, node.clientHeight), onHover));
}

// ---------- Réactions aux décisions ----------

const colorOf = (r: Reaction) => (r.change === null ? HOLD : direction(r.change));

function reactionReadout(r: Reaction): string {
  const texts = td();
  const decision = r.change === null ? texts.rateUnknown : texts.rateDecision(r.change);
  return texts.reactionReadout(formatFullPeriod(r.date, false), decision, texts.maturities[maturity], basis(r[maturity], 1));
}

function renderReactions(): void {
  const node = $("banks-reactions");
  const items = reactions();
  if (!node || !banks.value) return;
  const texts = td();
  const { decision, ordinary } = banks.value.reactions;
  setText("banks-reactions-title", texts.reactionsTitle);
  $("banks-reactions-block")?.toggleAttribute("hidden", items.length === 0);
  if (items.length === 0) return;
  document.querySelectorAll<HTMLButtonElement>("#banks-maturity button").forEach((button) => {
    const value = button.dataset.value as Maturity;
    button.textContent = texts.maturities[value];
    button.classList.toggle("is-active", value === maturity);
    button.setAttribute("aria-pressed", String(value === maturity));
  });
  const keys = [UP, HOLD, DOWN].map((color, k) => {
    const key = el("span", "key", texts.decisions[k]);
    key.style.setProperty("--key", screenColor(color));
    return key;
  });
  $("banks-reactions-legend")?.replaceChildren(...keys, el("span", "key key--band", texts.ordinaryBand(formatNumber(ordinary[maturity], 1))));
  setText("banks-reactions-score", texts.reactionScore(formatNumber(decision[maturity], 1), formatNumber(ordinary[maturity], 1), items.length));

  const width = node.clientWidth || 420;
  const height = Math.max(150, node.clientHeight);
  const [left, right, top, bottom] = [2, width - 38, 8, height - 22];
  const scale = niceScale([...items.map((r) => r[maturity]), 0, ordinary[maturity], -ordinary[maturity]], 0, 4);
  const band = (right - left) / items.length;
  const y = (v: number) => top + ((scale.hi - v) / (scale.hi - scale.lo)) * (bottom - top);
  const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "surprise" });
  root.append(
    svg("rect", {
      x: left,
      y: y(ordinary[maturity]),
      width: right - left,
      height: y(-ordinary[maturity]) - y(ordinary[maturity]),
      class: "banks__band",
    }),
  );
  for (const tick of scale.ticks) {
    root.append(
      svg("line", { x1: left, x2: right, y1: y(tick), y2: y(tick), class: tick === 0 ? "banks__zero" : "chart__grid" }),
      svg("text", { x: right + 7, y: y(tick) + 4 }, formatNumber(tick, 0, true)),
    );
  }
  const read = (r: Reaction | null) => setText("banks-reactions-readout", reactionReadout(r ?? items[items.length - 1]));
  let year = "";
  items.forEach((r, i) => {
    const x = left + i * band;
    const [a, b] = [y(Math.max(0, r[maturity])), y(Math.min(0, r[maturity]))];
    const bar = svg("rect", { x: x + band * 0.18, y: a, width: band * 0.64, height: Math.max(1.5, b - a) });
    bar.style.fill = screenColor(colorOf(r));
    root.append(bar);
    const own = r.date.slice(0, 4);
    if (own !== year && (year !== "" || i === 0) && i + 2 < items.length) root.append(svg("text", { x: x + band * 0.18, y: height - 5 }, own));
    year = own;
    const hit = svg("rect", { x, y: 0, width: band, height, fill: "transparent" });
    hit.addEventListener("pointerenter", () => read(r));
    root.append(hit);
  });
  root.addEventListener("pointerleave", () => read(null));
  read(null);
  node.replaceChildren(root);
}

// ---------- Écran ----------

function render(): void {
  const texts = td();
  const ready = list().length > 0;
  $("banks-content")?.toggleAttribute("hidden", !ready);
  $("banks-empty")?.toggleAttribute("hidden", ready);
  setText("banks-empty", banks.error ? texts.unavailable : texts.loading);
  setHeading("banks", titleText(), subText());
  if (!ready || !isShown("banks")) return;
  // La BRI n'a encore rien envoyé : la BCE seule, et on le dit.
  setText("banks-note", list().length < 2 ? texts.banksMissing : texts.banksNote);
  renderTable();
  renderRate();
  renderReactions();
}

export async function banksPng(): Promise<Uint8Array | null> {
  const drawn = chosenSeries();
  if (!drawn || !banks.value) return null;
  const texts = td();
  const { ordinary, decision } = banks.value.reactions;
  return renderBanksImage({
    title: titleText(),
    note: subText(),
    head: texts.banksHead,
    rows: lines().map(({ name, rate, step, day, year, color }) => ({ cells: [name, rate, step, day, year], color })),
    chartTitle: texts.reactionsTitle,
    chartNote: texts.maturities[maturity],
    bars: reactions().map((r) => ({ date: parsePeriod(r.date)?.getFullYear() ?? 0, value: r[maturity], color: colorOf(r) })),
    ordinary: ordinary[maturity],
    legend: [UP, HOLD, DOWN].map((color, k) => ({ name: texts.decisions[k], color })),
    band: texts.ordinaryBand(formatNumber(ordinary[maturity], 1)),
    score: texts.reactionScore(formatNumber(decision[maturity], 1), formatNumber(ordinary[maturity], 1), reactions().length),
    source: texts.banksSource,
  });
}

export function loadBanks(): void {
  void banks.load(render);
  render();
}

export function resizeBanks(): void {
  renderRate();
  renderReactions();
}

export function setupBanks(): void {
  $("banks-maturity")?.append(
    ...(["two", "ten"] as Maturity[]).map((value) => {
      const button = el("button");
      button.type = "button";
      button.dataset.value = value;
      return button;
    }),
  );
  $("banks-maturity")?.addEventListener("click", (event) => {
    const value = (event.target as Element | null)?.closest<HTMLElement>("button")?.dataset.value;
    if (value !== "two" && value !== "ten") return;
    maturity = value;
    keep("glaux.banks.maturity", value);
    renderReactions();
  });
  $("banks-table")?.addEventListener("click", (event) => {
    const code = (event.target as Element | null)?.closest<HTMLElement>("tr[data-code]")?.dataset.code;
    if (!code || code === chosen) return;
    chosen = code;
    keep("glaux.banks.bank", code);
    document.querySelectorAll<HTMLElement>("#banks-table tr[data-code]").forEach((row) => {
      row.classList.toggle("is-selected", row.dataset.code === code);
      row.querySelector("button")?.setAttribute("aria-pressed", String(row.dataset.code === code));
    });
    renderRate();
  });
}
