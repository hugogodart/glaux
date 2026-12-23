// Barres empilées par mois (décomposition de l'inflation, simulateur), avec le total en trait.
// Un seul dessin, en éléments simples, rendu à l'écran (SVG, survolable) ou dans une image (canvas).

import { COLORS, niceScale, screenColor } from "./chart";
import { svg } from "./dom";
import { formatNumber } from "./format";
import type { Contribution } from "./inflation";
import { SANS } from "./export";

/** Couleurs des composantes, dans l'ordre de PARTS (inflation.ts). */
export const PART_COLORS = [COLORS.energie, COLORS.services, COLORS.aliments, COLORS.biens];

export type Stacked = {
  months: Contribution[];
  /** Total de chaque mois : l'inflation publiée, ou simulée. */
  totals: number[];
  /** Rang du premier mois simulé (absent : tout est publié). */
  future?: number;
  futureLabel?: string;
  /** Prévisions de la BCE : une valeur par trimestre, du rang `start` au rang `end`. */
  reference?: { start: number; end: number; value: number }[];
};

type Mark =
  | { kind: "rect"; x: number; y: number; w: number; h: number; color: string; opacity: number }
  | { kind: "line"; points: [number, number][]; color: string; width: number; dash?: number[] }
  | { kind: "text"; x: number; y: number; text: string; anchor: "start" | "middle"; color: string };

type Layout = { marks: Mark[]; x: (i: number) => number; band: number; top: number; bottom: number };

function layout(chart: Stacked, width: number, height: number, font: number): Layout {
  const { months, totals } = chart;
  const future = chart.future ?? months.length;
  const sum = (parts: number[], sign: 1 | -1) => parts.reduce((a, v) => a + (v * sign > 0 ? v : 0), 0);
  const reference = (chart.reference ?? []).map((r) => r.value);
  const highs = [...months.map((m) => sum(m.parts, 1)), ...totals, ...reference];
  const lows = [...months.map((m) => sum(m.parts, -1)), ...totals];
  const scale = niceScale([Math.min(0, ...lows), Math.max(...highs)], 1, Math.max(3, Math.round(height / (font * 4.6))));
  const [top, bottom, left, right] = [font * 0.8, height - font * 1.9, 2, width - font * 3.1];
  const band = (right - left) / months.length;
  const x = (i: number) => left + (i + 0.5) * band;
  const y = (v: number) => top + ((scale.hi - v) / (scale.hi - scale.lo)) * (bottom - top);
  const marks: Mark[] = [];
  const decimals = scale.step % 1 ? 1 : 0;
  for (const tick of scale.ticks) {
    const width = Math.abs(tick) < 1e-9 ? font / 8 : font / 13;
    marks.push({ kind: "line", points: [[left, y(tick)], [right, y(tick)]], color: COLORS.trait, width });
    marks.push({
      kind: "text",
      x: right + font * 0.6,
      y: y(tick) + font * 0.36,
      text: formatNumber(tick, decimals),
      anchor: "start",
      color: COLORS.doux,
    });
  }
  months.forEach((month, i) => {
    let [up, down] = [0, 0];
    month.parts.forEach((value, k) => {
      const from = value >= 0 ? up : down;
      if (value >= 0) up += value;
      else down += value;
      const [a, b] = [y(Math.max(from, from + value)), y(Math.min(from, from + value))];
      // Filet du fond entre deux morceaux : ils restent distincts sans la couleur.
      if (b - a < 0.4) return;
      marks.push({
        kind: "rect",
        x: x(i) - band * 0.4,
        y: a + font / 26,
        w: band * 0.8,
        h: Math.max(0.5, b - a - font / 13),
        color: PART_COLORS[k],
        opacity: i >= future ? 0.5 : 1,
      });
    });
    const january = month.period.endsWith("-01");
    if (january && (band * 12 > font * 3.6 || Number(month.period.slice(0, 4)) % 2 === 0)) {
      const label = { text: month.period.slice(0, 4), anchor: "middle" as const, color: COLORS.doux };
      marks.push({ kind: "text", x: Math.max(font * 1.3, x(i)), y: height - font * 0.35, ...label });
    }
  });
  const path = (from: number, to: number) => totals.slice(from, to).map((v, i): [number, number] => [x(from + i), y(v)]);
  const trace = (points: [number, number][], dash?: number[]) => {
    if (points.length < 2) return;
    marks.push({ kind: "line", points, color: COLORS.sol, width: font * 0.42 });
    marks.push({ kind: "line", points, color: COLORS.texte, width: font * 0.19, dash });
  };
  trace(path(0, future));
  if (future < months.length) {
    trace(path(Math.max(0, future - 1), months.length), [font * 0.4, font * 0.32]);
    const edge = x(future) - band / 2;
    marks.push({ kind: "line", points: [[edge, top], [edge, bottom]], color: COLORS.doux, width: font / 13 });
    if (chart.futureLabel) {
      const at = { x: edge + font * 0.6, y: top + font * 0.85 };
      marks.push({ kind: "text", ...at, text: chart.futureLabel, anchor: "start", color: COLORS.doux });
    }
  }
  for (const { start, end, value } of chart.reference ?? []) {
    const points: [number, number][] = [[x(start) - band * 0.45, y(value)], [x(end) + band * 0.45, y(value)]];
    marks.push({ kind: "line", points, color: COLORS.sol, width: font * 0.5 });
    marks.push({ kind: "line", points, color: COLORS.extreme, width: font * 0.27 });
  }
  return { marks, x, band, top, bottom };
}

/** Version écran. `onHover` : rang du mois survolé, ou null. */
export function renderStacked(chart: Stacked, width: number, height: number, onHover: (i: number | null) => void): SVGSVGElement {
  const { marks, x, band, top, bottom } = layout(chart, width, height, 12);
  const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "stacked" });
  for (const mark of marks) {
    if (mark.kind === "rect") {
      const { x, y, w, h, opacity } = mark;
      root.append(svg("rect", { x, y, width: w, height: h, style: `fill: ${screenColor(mark.color)}`, opacity }));
    } else if (mark.kind === "line") {
      root.append(
        svg("polyline", {
          points: mark.points.map((p) => p.map((v) => v.toFixed(1)).join()).join(" "),
          style: `fill: none; stroke: ${screenColor(mark.color)}; stroke-width: ${mark.width}`,
          "stroke-dasharray": mark.dash?.join(" ") ?? "none",
          "stroke-linejoin": "round",
        }),
      );
    } else {
      const attributes = { x: mark.x, y: mark.y, "text-anchor": mark.anchor, style: `fill: ${screenColor(mark.color)}` };
      root.append(svg("text", attributes, mark.text));
    }
  }
  const cursor = svg("line", { y1: top, y2: bottom, class: "chart__cursor", visibility: "hidden" });
  root.append(cursor, svg("rect", { width, height, fill: "transparent" }));
  root.addEventListener("pointermove", (event) => {
    const ratio = (event.clientX - root.getBoundingClientRect().left - x(0)) / band;
    const i = Math.min(chart.months.length - 1, Math.max(0, Math.round(ratio)));
    cursor.setAttribute("x1", String(x(i)));
    cursor.setAttribute("x2", String(x(i)));
    cursor.setAttribute("visibility", "visible");
    onHover(i);
  });
  root.addEventListener("pointerleave", () => {
    cursor.setAttribute("visibility", "hidden");
    onHover(null);
  });
  return root;
}

/** Version image : dans le rectangle donné, texte de `font` pixels. */
export function drawStacked(
  ctx: CanvasRenderingContext2D,
  chart: Stacked,
  box: { left: number; top: number; width: number; height: number },
  font: number,
): void {
  ctx.save();
  ctx.translate(box.left, box.top);
  ctx.font = `${font}px ${SANS}`;
  ctx.lineJoin = "round";
  for (const mark of layout(chart, box.width, box.height, font).marks) {
    if (mark.kind === "rect") {
      ctx.globalAlpha = mark.opacity;
      ctx.fillStyle = mark.color;
      ctx.fillRect(mark.x, mark.y, mark.w, mark.h);
      ctx.globalAlpha = 1;
    } else if (mark.kind === "line") {
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = mark.width;
      ctx.setLineDash(mark.dash ?? []);
      ctx.beginPath();
      mark.points.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
    } else {
      ctx.fillStyle = mark.color;
      ctx.textAlign = mark.anchor === "middle" ? "center" : "left";
      ctx.fillText(mark.text, mark.x, mark.y);
    }
  }
  ctx.restore();
}
