// Fiche d'une publication, ouverte depuis « Calendrier et surprises » : avant la sortie, l'attendu,
// l'écart habituel et ce qui peut faire bouger le chiffre ; après, la surprise et d'où elle vient.
// Trois sortes : inflation (hicp), PIB (gdp), décision de la BCE (ecb). Calculs : src/brief.ts.
// La même description sert à l'écran et à l'image exportée (renderBriefImage).

import { invoke } from "@tauri-apps/api/core";

import { formatCountdown, upcomingEvents, type AgendaKind } from "./agenda";
import { NOISE, hurdle, partLines, usualGap } from "./brief";
import { renderBriefImage, type BriefImage, type BriefRow } from "./desk-export";
import { setHeading } from "./desk-heading";
import { banks, components, outlook } from "./desk-source";
import { dotsSvg, type Dot, type Dots } from "./dots";
import { $, el } from "./dom";
import { formatFullPeriod, formatNumber, formatPercent, parsePeriod } from "./format";
import { locale, t } from "./i18n";
import { tb } from "./i18n-brief";
import { td } from "./i18n-desk";
import type { Display } from "./indicators";
import { PARTS, contribution, readPrices } from "./inflation";
import type { DashboardView, JournalView, Observation, Reaction, Release } from "./types";

/** Indicateurs du trimestre, dans la fiche du PIB. `down` : une baisse est une bonne nouvelle. */
const ACTIVITY = [{ id: "esi" }, { id: "consumer_confidence" }, { id: "industry" }, { id: "retail" }, { id: "unemployment", down: true }];
/** Lignes de la fiche de la BCE. */
const WATCHED = ["hicp", "core_inflation", "gdp_yoy", "unemployment"];
const DECISIONS = 12;
const TARGET = 2;

type Host = {
  dashboard: () => DashboardView | null;
  display: (id: string) => Display | undefined;
  /** Ouvre « Mes prévisions » sur cet indicateur et cette période. */
  write: (series: string, period: string) => void;
  /** Ouverture ou fermeture : l'écran et les boutons d'export changent. */
  changed: () => void;
};

type Model = BriefImage & { note: string; pending: boolean };

let host: Host = { dashboard: () => null, display: () => undefined, write: () => undefined, changed: () => undefined };
let open: { kind: AgendaKind; period: string } | null = null;
let journal: JournalView | null = null;
let activity = new Map<string, Observation[]>();
let model: Model | null = null;

// ---------- Mise en forme ----------

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
const pct = (value: number | null | undefined, signed = false) =>
  value === null || value === undefined ? "—" : formatPercent(value, 1, signed);
/** « 0,3 pt », « +0,3 pt ». */
const pt = (value: number, signed = false) => t().points(formatNumber(value, 1, signed));
const bp = (value: number, signed = false, digits = 0) => `${formatNumber(value, digits, signed)}\u202f${t().bpUnit}`;
const iso = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
const french = () => locale() === "fr-FR";

function write(period: string, options: Intl.DateTimeFormatOptions): string {
  const date = parsePeriod(period);
  return date ? new Intl.DateTimeFormat(locale(), options).format(date) : period;
}
const monthYear = (period: string) => write(period, { month: "long", year: "numeric" });
const longDay = (period: string) => write(period, { day: "numeric", month: "long", year: "numeric" });
const dayMonth = (period: string) => write(period, { day: "numeric", month: "long" });

/** « de décembre 2026 », « d'octobre 2026 » ; « in December 2026 ». */
function ofMonth(period: string, withYear = true): string {
  const name = withYear ? monthYear(period) : write(period, { month: "long" });
  if (!french()) return `in ${name}`;
  return /^[ao]/.test(name) ? `d'${name}` : `de ${name}`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ---------- Publications ----------

/** Publications d'un indicateur, de la plus ancienne à la prochaine. Le jour J, le chiffre sorti compte. */
function releases(indicator: Release["indicator"]): Release[] {
  const past = (outlook.value?.past ?? []).filter((r) => r.indicator === indicator);
  const next = (outlook.value?.upcoming ?? []).filter((r) => r.indicator === indicator && !past.some((p) => p.period === r.period));
  return [...past, ...next];
}

const indicatorOf = (kind: AgendaKind) => (kind === "gdp" ? "gdp_qoq" : "hicp");
const decisions = () => (banks.value?.reactions.items ?? []).slice(-DECISIONS);
const nextDecision = () => (host.dashboard()?.agenda?.ecb ?? []).find((day) => day >= iso(new Date()) && !decisions().some((d) => d.date === day));

/** Périodes ouvrables, pour les flèches. */
function periods(kind: AgendaKind): string[] {
  if (kind !== "ecb") return releases(indicatorOf(kind)).map((r) => r.period);
  const next = nextDecision();
  return [...decisions().map((d) => d.date), ...(next ? [next] : [])];
}

// ---------- Ma prévision ----------

const seriesOf = (kind: AgendaKind) => (kind === "ecb" ? "deposit_rate" : indicatorOf(kind));
const myForecast = (kind: AgendaKind, period: string) => journal?.entries.find((e) => e.series === seriesOf(kind) && e.period === period);

/** Case du haut ; rien dans la démo (pas de journal), ni après coup sans prévision écrite. */
function mine(kind: AgendaKind, period: string, actual: number | null): BriefImage["figures"] {
  const texts = tb();
  if (!journal) return [];
  const entry = myForecast(kind, period);
  const digits = kind === "ecb" ? 2 : 1;
  if (!entry) return actual === null ? [{ name: texts.mine, value: "—", note: texts.mineNone }] : [];
  const gap = actual === null ? null : entry.value - actual;
  const note = gap === null ? texts.mineMade(formatFullPeriod(entry.made, false)) : texts.mineGap(t().points(formatNumber(gap, digits, true)));
  return [{ name: texts.mine, value: formatPercent(entry.value, digits), note }];
}

/** « Ta prévision est plus proche… », une fois le chiffre sorti. */
function mineVerdict(kind: AgendaKind, release: Release): string[] {
  const entry = myForecast(kind, release.period);
  if (!entry || release.actual === null || release.expected === null) return [];
  const [own, ecb] = [round(Math.abs(entry.value - release.actual)), round(Math.abs(release.expected - release.actual))];
  const texts = tb();
  if (own === ecb) return [texts.mineSame(pt(own))];
  return [own < ecb ? texts.mineBetter(pt(own), pt(ecb)) : texts.mineWorse(pt(own), pt(ecb))];
}

// ---------- Inflation et PIB : partie commune ----------

const gapOf = (r: Release) => round((r.actual ?? 0) - (r.expected ?? 0));

function common(kind: "hicp" | "gdp", release: Release) {
  const texts = tb();
  const all = releases(release.indicator);
  const usual = usualGap(all, release.period);
  const edition = release.edition ? monthYear(release.edition) : "";
  const signed = kind === "gdp";
  const before = all[all.findIndex((r) => r.period === release.period) - 1];
  const name = kind === "gdp" ? formatFullPeriod(release.period, true) : ofMonth(release.period);
  const out = release.actual !== null;
  const known = release.actual !== null && release.expected !== null;
  const gap = known ? gapOf(release) : 0;

  let title = texts.waiting(`${td().indicators[release.indicator]}, ${formatFullPeriod(release.period, true)}`);
  const [expected, actual, previous] = [pct(release.expected, signed), pct(release.actual, signed), pct(release.previous, signed)];
  if (kind === "hicp") {
    if (known) title = texts.hicpAfter(name, actual, expected, gap);
    else if (out) title = texts.hicpAlone(name, actual);
    else if (release.expected !== null) title = texts.hicpBefore(name, expected, round(release.expected - (release.previous ?? release.expected)), previous);
  } else if (known) title = texts.gdpAfter(name, actual, pct(release.expected), gap);
  else if (out) title = texts.gdpAlone(name, actual);
  else if (release.expected !== null) title = texts.gdpBefore(name, expected, previous);

  const event = upcomingEvents(host.dashboard()?.agenda).find((e) => e.kind === kind);
  const sub = out ? (edition ? texts.subAfter(edition) : "") : event ? texts.subBefore(longDay(iso(event.date)), formatCountdown(event.daysLeft)) : "";

  const figures = out
    ? [
        { name: texts.published, value: actual, note: formatFullPeriod(release.period, true) },
        { name: texts.expected, value: expected, note: edition && texts.expectedNote(edition) },
        { name: texts.surprise, value: known ? pt(gap, true) : "—", note: usual ? texts.surpriseNote(pt(usual.gap)) : "" },
      ]
    : [
        { name: texts.expected, value: expected, note: edition && texts.expectedNote(edition) },
        { name: texts.latest, value: previous, note: before ? formatFullPeriod(before.period, true) : "" },
        { name: texts.usual, value: usual ? pt(usual.gap) : "—", note: usual ? texts.usualNote(usual.count) : "" },
      ];

  const points: string[] = [];
  if (known && usual) {
    points.push(Math.abs(gap) < NOISE ? texts.noSurprise : Math.abs(gap) > usual.gap + 0.05 ? texts.bigger(pt(usual.gap)) : texts.usualSize(pt(usual.gap)));
  }
  if (!out && usual && release.expected !== null) {
    points.push(texts.range(pt(usual.gap), pct(round(release.expected - usual.gap), signed), pct(round(release.expected + usual.gap), signed)));
  }
  const short = (period: string) => (period.includes("Q") ? formatFullPeriod(period, true) : write(period, { month: "short" }));
  const dots: Dot[] = all.map((r) => ({
    id: r.period,
    label: short(r.period),
    expected: r.expected,
    actual: r.actual,
    large: r.expected !== null && r.actual !== null && Math.abs(gapOf(r)) >= NOISE,
  }));
  return { title, sub, figures: [...figures, ...mine(kind, release.period, release.actual)], points, usual, gap, known, out, dots };
}

// ---------- Inflation ----------

function hicpModel(release: Release): Model {
  const texts = tb();
  const base = common("hicp", release);
  const core = releases("core_inflation").find((r) => r.period === release.period);
  const prices = components.value && readPrices(components.value.data);
  const lines = prices ? partLines(prices, outlook.value?.editions ?? [], release) : [];
  const points = [...base.points];
  const missing = lines.some((line) => line.expected === null);
  let [head, rows, note]: [string[], BriefRow[], string] = [[], [], ""];

  if (base.out) {
    head = ["", texts.colExpected, texts.colActual, texts.colGap, texts.colEffect];
    const cells = (expected: number | null, actual: number | null) => {
      const gap = expected === null || actual === null ? null : round(round(actual) - round(expected));
      return [pct(expected), pct(actual), gap === null ? "—" : pt(gap, true)];
    };
    const detailed = lines.some((line) => line.actual !== null);
    rows = [
      ...lines.map((line) => ({
        cells: [texts.parts[line.part], ...cells(line.expected, line.actual), line.effect === null ? "—" : formatNumber(line.effect, 1, true)],
        bar: line.effect,
      })),
      { cells: [texts.total, ...cells(release.expected, release.actual), base.known ? formatNumber(base.gap, 1, true) : "—"], bar: null, strong: true },
      ...(core ? [{ cells: [texts.core, ...cells(core.expected, core.actual), ""], bar: null }] : []),
    ];
    note = !detailed ? texts.noParts : missing ? texts.noDetail : texts.effectNote;
    points.push(...explain(lines, base.gap, base.known && detailed && !missing));
    if (core && core.expected !== null && core.actual !== null) points.push(texts.coreGap(pct(core.actual), pct(core.expected), gapOf(core)));
    points.push(...mineVerdict("hicp", release));
  } else {
    const last = prices && contribution(prices, prices.last);
    head = ["", prices ? write(prices.last, { month: "short", year: "numeric" }) : "", texts.colExpected, texts.colHurdle];
    const total = prices && hurdle(prices, "total", release.period);
    rows = [
      ...lines.map((line) => ({ cells: [texts.parts[line.part], pct(line.before), pct(line.expected), pct(line.hurdle, true)], bar: null })),
      { cells: [texts.total, pct(release.previous), pct(release.expected), pct(total, true)], bar: null, strong: true },
      ...(core ? [{ cells: [texts.core, pct(core.previous), pct(core.expected), "—"], bar: null }] : []),
    ];
    note = lines.length ? (missing ? texts.noDetail : texts.hurdleNote) : texts.noParts;
    if (prices && total !== null) {
      const year = `${Number(release.period.slice(0, 4)) - 1}${release.period.slice(4)}`;
      const rise = round(total);
      points.unshift(rise === 0 ? texts.hurdleFlat(monthYear(year)) : texts.hurdle(pct(Math.abs(rise)), monthYear(year), rise > 0));
    }
    if (last) {
      const top = last.parts.indexOf(Math.max(...last.parts));
      points.push(texts.engine(capital(texts.theParts[PARTS[top]]), pt(last.parts[top]), pct(release.previous)));
    }
    if (base.usual) points.push(texts.same(pt(base.usual.same), pt(base.usual.gap), base.usual.count));
  }
  return {
    ...base,
    note: base.sub,
    points,
    table: { title: base.out ? texts.partsAfter : texts.partsBefore, head, rows, note },
    chart: { title: texts.chartHicp, unit: "", dots: { dots: base.dots, selected: release.period } },
    source: texts.sourceHicp,
    pending: false,
  };
}

/** D'où vient la surprise : la composante qui pèse le plus, puis ce qui joue en sens inverse. */
function explain(lines: ReturnType<typeof partLines>, gap: number, ready: boolean): string[] {
  if (!ready) return [];
  const texts = tb();
  const sorted = [...lines].sort((a, b) => (b.effect ?? 0) - (a.effect ?? 0));
  const [top, bottom] = [sorted[0], sorted[sorted.length - 1]];
  const effect = (line: (typeof lines)[number]) => pt(line.effect ?? 0, true);
  if (Math.abs(gap) < NOISE) {
    const offset = (top.effect ?? 0) >= NOISE && (bottom.effect ?? 0) <= -NOISE / 1.5;
    return offset ? [texts.offset(texts.theParts[top.part], effect(top), texts.theParts[bottom.part], effect(bottom))] : [];
  }
  const main = gap > 0 ? top : bottom;
  if (Math.sign(main.effect ?? 0) !== Math.sign(gap)) return [];
  if (Math.abs(main.effect ?? 0) < NOISE) return [texts.spread];
  const second = gap > 0 ? sorted[1] : sorted[sorted.length - 2];
  const against = lines.reduce((a, line) => a + (Math.sign(line.effect ?? 0) === -Math.sign(gap) ? (line.effect ?? 0) : 0), 0);
  return [
    texts.driver(texts.ofParts[main.part], effect(main), pct(main.expected), pct(main.actual)),
    ...((second.effect ?? 0) * Math.sign(gap) >= NOISE ? [texts.second(texts.ofParts[second.part], effect(second))] : []),
    ...(Math.abs(against) >= NOISE ? [texts.opposite(pt(against, true))] : []),
  ];
}

// ---------- PIB ----------

/** Moyenne des mois connus d'un trimestre. */
function quarterMean(points: Observation[] | undefined, quarter: string): { value: number; months: number } | null {
  const start = parsePeriod(quarter);
  if (!start || !points) return null;
  const months = [0, 1, 2].map((k) => iso(new Date(start.getFullYear(), start.getMonth() + k, 1)).slice(0, 7));
  const values = points.filter((o) => months.includes(o.date)).map((o) => o.value);
  return values.length ? { value: values.reduce((a, b) => a + b, 0) / values.length, months: values.length } : null;
}

function quarterBefore(quarter: string): string {
  const [year, q] = quarter.split("-Q").map(Number);
  return q === 1 ? `${year - 1}-Q4` : `${year}-Q${q - 1}`;
}

function gdpModel(release: Release): Model {
  const texts = tb();
  const base = common("gdp", release);
  const earlier = quarterBefore(release.period);
  const [name, former] = [formatFullPeriod(release.period, true), formatFullPeriod(earlier, true)];
  let [better, worse] = [0, 0];
  const rows = ACTIVITY.flatMap(({ id, down }): BriefRow[] => {
    const display = host.display(id);
    const [now, then] = [quarterMean(activity.get(id), release.period), quarterMean(activity.get(id), earlier)];
    if (!display || !now || !then) return [];
    const rate = display.kind === "rate";
    const change = round(round(now.value) - round(then.value));
    if (change !== 0) (change > 0) === !down ? better++ : worse++;
    const show = (value: number) => (rate ? pct(value) : formatNumber(value, 1));
    return [{ cells: [display.label, show(then.value), show(now.value), rate ? pt(change, true) : formatNumber(change, 1, true), `${now.months}/3`], bar: null }];
  });
  const points = [...base.points];
  if (rows.length) points.push(texts.activityCount(better, worse, former));
  if (base.usual) {
    points.push(texts.same(pt(base.usual.same), pt(base.usual.gap), base.usual.count));
    if (base.usual.count <= 4) points.push(texts.few);
  }
  points.push(...mineVerdict("gdp", release));
  return {
    ...base,
    note: base.sub,
    points,
    table: { title: texts.activity, head: ["", former, name, texts.colChange, texts.colKnown], rows, note: texts.activityNote },
    chart: { title: texts.chartGdp, unit: "", dots: { dots: base.dots, selected: release.period } },
    source: texts.sourceHicp,
    pending: rows.length === 0,
  };
}

// ---------- Décision de la BCE ----------

const movePoints = (d: Reaction) => (d.change === null ? "—" : d.change === 0 ? "0" : formatNumber(d.change, 0, true));

function ecbModel(day: string): Model {
  const texts = tb();
  const view = host.dashboard();
  const reactions = banks.value?.reactions;
  const past = decisions();
  const done = past.find((d) => d.date === day);
  const dots: Dots = {
    dots: past.map((d) => ({ id: d.date, label: write(d.date, { month: "short" }), expected: null, actual: d.two, large: false })),
    selected: day,
    fromZero: true,
  };
  const chart = { title: texts.chartEcb, unit: texts.bpAxis, dots };
  const shared = { chart, source: texts.sourceEcb, pending: !reactions || past.length === 0 };
  const [usual, ordinary] = [reactions?.decision.two ?? 0, reactions?.ordinary.two ?? 0];

  if (done) {
    const rate = done.rate === null ? "—" : formatPercent(done.rate, 2);
    const index = past.indexOf(done);
    const points = [texts.moveSize(bp(Math.abs(done.two), false, 1), bp(usual, false, 1), bp(ordinary, false, 1))];
    if (Math.abs(done.two) <= ordinary) points.push(texts.moveQuiet);
    const entry = myForecast("ecb", day);
    return {
      ...shared,
      title: texts.ecbAfter(longDay(day), done.change ?? 0, rate),
      note: texts.subEcbAfter,
      figures: [
        { name: texts.decision, value: done.change ? bp(done.change, true) : texts.noChange, note: texts.rateNote(rate) },
        { name: texts.two, value: bp(done.two, true), note: texts.onTheDay },
        { name: texts.ten, value: bp(done.ten, true), note: texts.onTheDay },
        ...(entry ? mine("ecb", day, done.rate) : [{ name: texts.ordinaryDay, value: bp(ordinary, false, 1), note: texts.ordinaryNote }]),
      ],
      points,
      table: {
        title: texts.decisions,
        head: ["", texts.colRate, texts.decision, texts.two, texts.ten],
        rows: past.slice(Math.max(0, Math.min(index - 3, past.length - 7)), Math.max(7, Math.min(index + 4, past.length))).map((d) => ({
          cells: [formatFullPeriod(d.date, false), d.rate === null ? "—" : formatPercent(d.rate, 2), movePoints(d), formatNumber(d.two, 0, true), formatNumber(d.ten, 0, true)],
          bar: null,
          strong: d === done,
        })),
        note: texts.decisionsNote,
      },
    };
  }

  const find = (id: string) => view?.indicators.find((i) => i.id === id)?.latest;
  const deposit = view?.announced?.value ?? find("deposit_rate")?.value;
  const [hicp, last] = [find("hicp"), past[past.length - 1]];
  const forecasts = view?.forecasts.find((s) => s.source === "ecb");
  // Même règle que l'écran Aujourd'hui : l'année en cours jusqu'en juin, puis la suivante.
  const date = parsePeriod(day) ?? new Date();
  const year = date.getFullYear() + (date.getMonth() < 6 ? 0 : 1);
  const seen = (id: string, y: number) => forecasts?.values.find((v) => v.indicator === id && v.year === y)?.value;
  const event = upcomingEvents(view?.agenda).find((e) => e.kind === "ecb");

  const points: string[] = [];
  if (hicp) {
    const gap = round(hicp.value - TARGET);
    points.push(gap === 0 ? texts.onTarget(pct(hicp.value)) : texts.versusTarget(pct(hicp.value), pt(Math.abs(gap)), gap > 0));
  }
  const [first, second] = [seen("hicp", year), seen("hicp", year + 1)];
  if (first !== undefined && second !== undefined) points.push(texts.path(pct(first), year, pct(second), year + 1));
  const today = iso(new Date());
  const before = (dates: string[] | undefined) => (dates ?? []).filter((d) => d >= today && d < day);
  const out = [
    ...before(view?.agenda?.hicp).map((d) => ({ d, text: texts.hicpOn(ofMonth(shiftMonth(d), false), dayMonth(d)) })),
    ...before(view?.agenda?.gdp).map((d) => ({ d, text: texts.gdpOn(formatFullPeriod(quarterReleased(d), true), dayMonth(d)) })),
  ].sort((a, b) => a.d.localeCompare(b.d)).map((o) => o.text);
  if (out.length) points.push(texts.meanwhile(out.length > 1 ? `${out.slice(0, -1).join(", ")} ${texts.and} ${out[out.length - 1]}` : out[0]));

  return {
    ...shared,
    title: texts.ecbBefore(longDay(day), deposit === undefined ? "—" : formatPercent(deposit, 2)),
    note: event ? texts.subEcb(longDay(day), formatCountdown(event.daysLeft)) : "",
    figures: [
      { name: texts.lastMove, value: last?.change ? bp(last.change, true) : texts.noChange, note: last ? formatFullPeriod(last.date, false) : "" },
      { name: texts.inflation, value: pct(hicp?.value), note: texts.target },
      { name: texts.usualMove, value: bp(usual, false, 1), note: texts.usualMoveNote(bp(ordinary, false, 1)) },
      ...mine("ecb", day, null),
    ],
    points,
    table: {
      title: texts.seen,
      head: ["", texts.colLatest, texts.ecbYear(year), texts.ecbYear(year + 1)],
      rows: WATCHED.flatMap((id): BriefRow[] => {
        const [display, latest] = [host.display(id), find(id)];
        return display && latest ? [{ cells: [display.label, pct(latest.value), pct(seen(id, year)), pct(seen(id, year + 1))], bar: null }] : [];
      }),
      note: forecasts ? texts.seenNote(monthYear(forecasts.edition)) : "",
    },
  };
}

/** Mois, ou trimestre, dont le chiffre sort ce jour-là. */
function shiftMonth(day: string): string {
  const date = parsePeriod(day) ?? new Date();
  return iso(new Date(date.getFullYear(), date.getMonth() - 1, 1)).slice(0, 7);
}

function quarterReleased(day: string): string {
  const date = parsePeriod(day) ?? new Date();
  return quarterBefore(`${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`);
}

// ---------- Écran ----------

function build(): Model | null {
  if (!open) return null;
  const { kind, period } = open;
  if (kind === "ecb") return ecbModel(period);
  const release = releases(indicatorOf(kind)).find((r) => r.period === period);
  return release ? (kind === "gdp" ? gdpModel(release) : hicpModel(release)) : null;
}

const nameOf = (kind: AgendaKind, period: string) => (kind === "ecb" ? longDay(period) : kind === "gdp" ? formatFullPeriod(period, true) : monthYear(period));

function button(id: string, className: string, text: string, label: string, action: () => void): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  node.id = id;
  if (label) node.setAttribute("aria-label", label);
  node.addEventListener("click", action);
  return node;
}

function navigation(kind: AgendaKind, period: string): HTMLElement {
  const texts = tb();
  const list = periods(kind);
  const at = list.indexOf(period);
  const step = (id: string, sign: string, label: string, to: string | undefined) => {
    const node = button(id, "brief__step", sign, to ? `${label} : ${nameOf(kind, to)}` : label, () => to && show(kind, to));
    node.disabled = !to;
    if (to) node.setAttribute("data-tooltip", nameOf(kind, to));
    return node;
  };
  return el(
    "div",
    "brief__nav",
    button("brief-back", "more", `‹ ${texts.back}`, "", closeBrief),
    el("div", "brief__steps", step("brief-older", "‹", texts.older, list[at - 1]), el("b", "", capital(nameOf(kind, period))), step("brief-newer", "›", texts.newer, list[at + 1])),
  );
}

function table({ head, rows }: BriefImage["table"]): HTMLTableElement {
  const top = el("tr", "", ...head.map((name) => el("th", "", name)));
  const largest = Math.max(0.3, ...rows.map((row) => Math.abs(row.bar ?? 0)));
  const barred = rows.some((row) => typeof row.bar === "number");
  const body = rows.map((row) => {
    const name = el("th", "", row.cells[0]);
    name.scope = "row";
    const cells = row.cells.slice(1).map((text, k) => el("td", k === 1 ? "is-main" : "", text));
    if (barred) {
      const bar = el("span", "brief__bar");
      const size = ((row.bar ?? 0) / largest) * 50;
      bar.style.left = `${Math.min(50, 50 + size)}%`;
      bar.style.width = `${Math.abs(size)}%`;
      cells.push(el("td", "brief__cell", el("span", row.bar === null ? "" : "brief__axis", bar)));
    }
    return el("tr", row.strong ? "is-strong" : "", name, ...cells);
  });
  if (barred) top.append(el("th", "brief__cell"));
  return el("table", "sheet__table brief__table", el("thead", "", top), el("tbody", "", ...body));
}

function chart(m: Model, kind: AgendaKind): void {
  const plot = $("brief-plot");
  if (!plot) return;
  const readout = $("brief-readout");
  const read = (id: string | null) => {
    if (!readout) return;
    const dot = m.chart.dots.dots.find((d) => d.id === id);
    if (!dot) readout.textContent = tb().chartHint;
    else if (kind === "ecb") readout.textContent = `${longDay(dot.id)} : ${bp(dot.actual ?? 0, true)}`;
    else {
      const [expected, actual] = [pct(dot.expected), pct(dot.actual)];
      readout.textContent =
        dot.actual === null || dot.expected === null
          ? `${nameOf(kind, dot.id)} : ${dot.actual === null ? `${tb().colExpected.toLowerCase()} ${expected}` : actual}`
          : td().surpriseReadout(formatFullPeriod(dot.id, true), expected, actual, formatNumber(round(dot.actual - dot.expected), 1, true));
    }
  };
  read(null);
  plot.replaceChildren(dotsSvg(m.chart.dots, plot.clientWidth || 420, 190, read, (id) => show(kind, id)));
}

function render(): void {
  const page = $("calendar-brief");
  if (!open || !page) return;
  const { kind, period } = open;
  const texts = tb();
  const focused = document.activeElement?.id;
  model = build();
  if (!model) {
    page.replaceChildren(navigation(kind, period), el("p", "soft", t().mapEmpty));
    return;
  }
  const m = model;
  setHeading("calendar", m.title, m.note);
  const figures = m.figures.map(({ name, value, note }) => {
    const box = el("div", "", el("span", "soft", name), el("strong", "", value), el("span", "soft", note));
    if (name === texts.mine && value === "—") {
      box.lastElementChild?.replaceWith(button("brief-write", "more", texts.mineWrite, "", () => host.write(seriesOf(kind), period)));
    }
    return box;
  });
  const key = kind === "ecb" ? [el("span", "", m.chart.unit)] : [el("span", "dot dot--expected", texts.keyExpected), el("span", "dot dot--actual", texts.keyActual)];
  page.replaceChildren(
    navigation(kind, period),
    el("div", "brief__figures", ...figures),
    el(
      "div",
      "brief__body",
      el("section", "", el("h2", "", m.table.title), table(m.table), el("p", "soft hint", m.table.note)),
      el(
        "div",
        "",
        el("section", "", el("h2", "", texts.points), el("ul", "list", ...m.points.map((text) => el("li", "", text)))),
        el("section", "brief__chart", el("div", "head", el("h2", "", m.chart.title), el("div", "legend", ...key)), plotBox(), readoutBox()),
      ),
    ),
  );
  chart(m, kind);
  if (focused?.startsWith("brief-")) (($(focused) as HTMLButtonElement | null)?.disabled ? $("brief-back") : $(focused))?.focus();
}

function plotBox(): HTMLElement {
  const node = el("div", "brief__plot");
  node.id = "brief-plot";
  return node;
}

function readoutBox(): HTMLElement {
  const node = el("p", "soft hint");
  node.id = "brief-readout";
  return node;
}

/** Données propres à une sorte de fiche ; chaque arrivée redessine. */
async function loadData(kind: AgendaKind): Promise<void> {
  void invoke<JournalView | null>("get_journal")
    .then((view) => {
      journal = view;
      render();
    })
    .catch(() => undefined);
  if (kind === "ecb") return banks.load(render);
  if (kind === "hicp") return components.load(render);
  const lists = await Promise.all(ACTIVITY.map(({ id }) => invoke<Observation[]>("get_history", { id, months: 36, until: null }).catch(() => [])));
  activity = new Map(ACTIVITY.map(({ id }, k) => [id, lists[k]]));
  render();
}

function show(kind: AgendaKind, period: string): void {
  open = { kind, period };
  render();
}

/** Ouvre la fiche d'une période ; sans période, la prochaine publication. */
export function openBrief(kind: AgendaKind, period?: string): void {
  const list = periods(kind);
  const wanted = period ?? (kind === "ecb" ? nextDecision() : (outlook.value?.upcoming ?? []).find((r) => r.indicator === indicatorOf(kind))?.period) ?? list[list.length - 1];
  if (!wanted) return;
  open = { kind, period: wanted };
  host.changed();
  $("view-calendar")?.scrollTo(0, 0);
  $("brief-back")?.focus({ preventScroll: true });
}

export function closeBrief(): void {
  if (!open) return;
  [open, model] = [null, null];
  $("calendar-brief")?.replaceChildren();
  host.changed();
}

export const briefOpen = () => open !== null;

/** Affiche la fiche ouverte à la place de la liste ; faux s'il n'y en a pas. */
export function renderBrief(): boolean {
  $("calendar-list")?.toggleAttribute("hidden", open !== null);
  $("calendar-brief")?.toggleAttribute("hidden", open === null);
  if (open) render();
  return open !== null;
}

/** Données à jour demandées par le bouton d'actualisation, ou au retour sur l'écran. */
export function reloadBrief(): void {
  if (open) void loadData(open.kind);
}

export function resizeBrief(): void {
  if (open && model) chart(model, open.kind);
}

export function setupBrief(given: Host): void {
  host = given;
  $("view-calendar")?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeBrief();
  });
}

export async function briefPng(): Promise<Uint8Array | null> {
  return model && renderBriefImage({ ...model, pointsTitle: tb().points, key: open?.kind === "ecb" ? [] : [tb().keyExpected, tb().keyActual] });
}
