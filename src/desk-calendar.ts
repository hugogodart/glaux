// Écran « Calendrier et surprises » : ce que la BCE attend des prochaines publications, et l'écart
// entre l'attendu et le publié sur les 12 derniers mois. Calculs de Rust (projections.rs).

import { formatCountdown, formatEventDate, upcomingEvents } from "./agenda";
import { niceScale } from "./chart";
import { openBrief, reloadBrief, renderBrief, resizeBrief } from "./desk-brief";
import { setHeading } from "./desk-heading";
import { outlook } from "./desk-source";
import { $, el, setText, svg } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent, parsePeriod } from "./format";
import { locale } from "./i18n";
import { td } from "./i18n-desk";
import type { DashboardView, Release } from "./types";

const INDICATORS = ["hicp", "core_inflation", "gdp_qoq"];
const PRICES = ["hicp", "core_inflation"];
/** En dessous, l'écart peut venir des arrondis. */
const NOISE = 0.15;

let dashboard: () => DashboardView | null = () => null;

const rate = (value: number | null) => (value === null ? "—" : formatPercent(value));
const gapOf = (r: Release) => (r.actual ?? 0) - (r.expected ?? 0);

function renderUpcoming(): void {
  const texts = td();
  const table = $("calendar-table");
  if (!table) return;
  const head = el("tr");
  head.append(...[texts.colDate, texts.colRelease, texts.colExpected, texts.colPrevious].map((name) => el("th", "", name)));
  const events = upcomingEvents(dashboard()?.agenda).sort((a, b) => a.date.getTime() - b.date.getTime());
  const body = el("tbody");
  const line = (event: (typeof events)[number], name: string, expected: string, previous: string) => {
    const when = el("td", "", formatEventDate(event.date), el("span", "soft", ` ${formatCountdown(event.daysLeft)}`));
    const link = el("button", "calendar__open", name);
    link.type = "button";
    link.addEventListener("click", () => openBrief(event.kind));
    const title = el("th", "", link);
    title.scope = "row";
    title.setAttribute("data-tooltip", event.hint);
    body.append(el("tr", "", when, title, el("td", "is-main", expected), el("td", "", previous)));
  };
  for (const event of events) {
    if (event.kind === "ecb") {
      const deposit = dashboard()?.announced?.value ?? dashboard()?.indicators.find((i) => i.id === "deposit_rate")?.latest?.value;
      line(event, texts.ecbDecision, "", deposit === undefined ? "" : formatPercent(deposit, 2));
      continue;
    }
    const wanted = event.kind === "hicp" ? ["hicp", "core_inflation"] : ["gdp_qoq"];
    const releases = (outlook.value?.upcoming ?? []).filter((r) => wanted.includes(r.indicator));
    if (releases.length === 0) line(event, event.label, "", "");
    for (const r of releases) {
      line(event, `${texts.indicators[r.indicator]}, ${formatFullPeriod(r.period, true)}`, rate(r.expected), rate(r.previous));
    }
  }
  table.replaceChildren(el("thead", "", head), body);
}

/** Un point creux (attendu), un point plein (publié), reliés : la longueur du trait est la surprise. */
function chart(releases: Release[], values: number[], width: number, read: (r: Release | null) => void): SVGSVGElement {
  const [height, left, right, top, bottom] = [190, 6, width - 34, 12, 164];
  const scale = niceScale(values, 1, 4);
  const band = (right - left) / releases.length;
  const x = (i: number) => left + (i + 0.5) * band;
  const y = (v: number) => top + ((scale.hi - v) / (scale.hi - scale.lo)) * (bottom - top);
  const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "surprise" });
  for (const tick of scale.ticks) {
    root.append(
      svg("line", { x1: left, x2: right, y1: y(tick), y2: y(tick), class: "chart__grid" }),
      svg("text", { x: right + 7, y: y(tick) + 4 }, formatNumber(tick, scale.step % 1 ? 1 : 0)),
    );
  }
  const month = new Intl.DateTimeFormat(locale(), { month: "short" });
  releases.forEach((r, i) => {
    const date = parsePeriod(r.period);
    const quarter = r.period.includes("Q");
    // Mois : un nom sur deux si la place manque.
    const label = quarter ? formatFullPeriod(r.period, true) : date ? month.format(date) : "";
    const [a, b] = [y(r.expected ?? 0), y(r.actual ?? 0)];
    const surprise = Math.abs(gapOf(r)) >= NOISE;
    root.append(
      svg("line", { x1: x(i), x2: x(i), y1: a, y2: b, class: surprise ? "surprise__gap is-large" : "surprise__gap" }),
      svg("circle", { cx: x(i), cy: a, r: 4.5, class: "surprise__expected" }),
      svg("circle", { cx: x(i), cy: b, r: 4.5, class: "surprise__actual" }),
    );
    if (band > 36 || i % 2 === releases.length % 2) root.append(svg("text", { x: x(i), y: height - 6, "text-anchor": "middle" }, label));
    const hit = svg("rect", { x: x(i) - band / 2, y: 0, width: band, height, fill: "transparent", class: "surprise__hit" });
    hit.addEventListener("pointerenter", () => read(r));
    hit.addEventListener("click", () => openBrief(quarter ? "gdp" : "hicp", r.period));
    root.append(hit);
  });
  root.addEventListener("pointerleave", () => read(null));
  return root;
}

function renderSurprises(): void {
  const texts = td();
  const container = $("calendar-charts");
  if (!container) return;
  const width = Math.floor((container.clientWidth - 40) / (container.clientWidth > 760 ? 2 : 1)) || 420;
  const known = (ids: string[]) => (outlook.value?.past ?? []).filter((r) => ids.includes(r.indicator) && r.expected !== null && r.actual !== null);
  const both = (releases: Release[]) => releases.flatMap((r) => [r.expected ?? 0, r.actual ?? 0]);
  const blocks = INDICATORS.flatMap((indicator) => {
    const releases = known([indicator]);
    if (releases.length === 0) return [];
    // Les deux inflations ont la même échelle : une surprise de 0,2 point y a la même taille.
    const values = both(PRICES.includes(indicator) ? known(PRICES) : releases);
    const gaps = releases.map(gapOf);
    const mean = gaps.reduce((a, g) => a + Math.abs(g), 0) / gaps.length;
    const score = texts.surpriseScore(
      formatNumber(mean, 1),
      gaps.filter((g) => g >= NOISE).length,
      gaps.filter((g) => g <= -NOISE).length,
      gaps.length,
    );
    const readout = el("span", "readout");
    const read = (release: Release | null) => {
      const r = release ?? releases[releases.length - 1];
      const period = formatFullPeriod(r.period, true);
      readout.textContent = texts.surpriseReadout(period, rate(r.expected), rate(r.actual), formatNumber(gapOf(r), 1, true));
    };
    read(null);
    const title = el("h3", "", texts.indicators[indicator]);
    return [el("section", "", el("div", "head", title, readout), chart(releases, values, width, read), el("p", "soft", score))];
  });
  const edition = outlook.value?.editions[outlook.value.editions.length - 1]?.edition;
  const latest = edition ? ` ${texts.edition(longMonth(edition))}.` : "";
  const method = el("section", "", el("h3", "", texts.methodTitle), el("p", "soft", `${texts.method}${latest}`));
  if (blocks.length > 0) blocks.push(method);
  for (const block of blocks) block.style.width = `${width}px`;
  container.replaceChildren(...blocks);
}

function render(): void {
  if (renderBrief()) return;
  const texts = td();
  const last = (outlook.value?.past ?? []).filter((r) => r.indicator === "hicp").pop();
  const title =
    last && last.expected !== null && last.actual !== null
      ? texts.calendarTitle(monthOf(last.period), rate(last.actual), rate(last.expected), gapOf(last))
      : texts.calendarFallback;
  setHeading("calendar", title, texts.calendarSub);
  setText("calendar-upcoming-title", texts.comingUp);
  setText("calendar-past-title", texts.surprises);
  const key = (name: string, text: string) => el("span", `dot dot--${name}`, text);
  $("calendar-key")?.replaceChildren(key("expected", texts.surpriseKey.expected), key("actual", texts.surpriseKey.actual));
  renderUpcoming();
  renderSurprises();
}

function longMonth(period: string): string {
  const date = parsePeriod(period);
  return date ? new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(date) : period;
}

/** « de novembre », « d'octobre » ; « in November ». */
function monthOf(period: string): string {
  const date = parsePeriod(period);
  const name = date ? new Intl.DateTimeFormat(locale(), { month: "long" }).format(date) : period;
  if (locale() !== "fr-FR") return `in ${name}`;
  return /^[ao]/.test(name) ? `d'${name}` : `de ${name}`;
}

export function loadCalendar(): void {
  void outlook.load(render);
  render();
  reloadBrief();
}

export function resizeCalendar(): void {
  resizeBrief();
  renderSurprises();
}

export function setupCalendar(getDashboard: () => DashboardView | null): void {
  dashboard = getDashboard;
}
