// Attendu (point creux) et publié (point plein), reliés par la surprise ; ou un simple écart à zéro
// (réaction des taux aux décisions de la BCE). Un seul dessin pour la fiche à l'écran (SVG,
// cliquable) et dans l'image exportée (canvas).

import { COLORS, niceScale, screenColor } from "./chart";
import { svg } from "./dom";
import { SANS } from "./export";
import { formatNumber } from "./format";

export type Dot = {
  /** Période ouverte au clic. */
  id: string;
  label: string;
  expected: number | null;
  actual: number | null;
  /** Surprise au-delà des arrondis : trait en couleur. */
  large: boolean;
};

export type Dots = { dots: Dot[]; selected: string; fromZero?: boolean };

type Mark =
  | { kind: "rect"; x: number; y: number; w: number; h: number; color: string }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { kind: "dot"; x: number; y: number; r: number; fill: string; stroke: string }
  | { kind: "text"; x: number; y: number; text: string; anchor: "start" | "middle"; color: string };

function layout({ dots, selected, fromZero }: Dots, width: number, height: number, font: number) {
  const values = dots.flatMap((d) => [d.expected, d.actual]).filter((v): v is number => v !== null);
  const scale = niceScale(fromZero ? [0, ...values] : values, 1, Math.max(3, Math.round(height / (font * 4.4))));
  const [left, right, top, bottom] = [2, width - font * 3, font * 0.9, height - font * 2.1];
  const band = (right - left) / Math.max(1, dots.length);
  const x = (i: number) => left + (i + 0.5) * band;
  const y = (v: number) => top + ((scale.hi - v) / (scale.hi - scale.lo)) * (bottom - top);
  const marks: Mark[] = [];
  const chosen = dots.findIndex((d) => d.id === selected);
  if (chosen >= 0) marks.push({ kind: "rect", x: x(chosen) - band / 2, y: 0, w: band, h: height, color: COLORS.creux });
  for (const tick of scale.ticks) {
    const zero = fromZero && Math.abs(tick) < 1e-9;
    marks.push({ kind: "line", x1: left, x2: right, y1: y(tick), y2: y(tick), color: zero ? COLORS.gris : COLORS.trait, width: 1 });
    marks.push({ kind: "text", x: right + font * 0.6, y: y(tick) + font * 0.35, text: formatNumber(tick, scale.step % 1 ? 1 : 0), anchor: "start", color: COLORS.doux });
  }
  // Un nom sur deux si la place manque, celui de la fiche toujours.
  const every = Math.ceil((font * 3.4) / band);
  const anchor = chosen >= 0 ? chosen : dots.length - 1;
  dots.forEach((dot, i) => {
    const from = fromZero ? 0 : dot.expected;
    if (from !== null && dot.actual !== null) {
      const color = dot.large ? COLORS.extreme : COLORS.gris;
      marks.push({ kind: "line", x1: x(i), x2: x(i), y1: y(from), y2: y(dot.actual), color, width: dot.large ? font / 3 : font / 6 });
    }
    if (dot.expected !== null) marks.push({ kind: "dot", x: x(i), y: y(dot.expected), r: font * 0.36, fill: COLORS.sol, stroke: COLORS.doux });
    if (dot.actual !== null) marks.push({ kind: "dot", x: x(i), y: y(dot.actual), r: font * 0.4, fill: COLORS.texte, stroke: COLORS.texte });
    if ((i - anchor) % every === 0) {
      marks.push({ kind: "text", x: x(i), y: height - font * 0.5, text: dot.label, anchor: "middle", color: i === chosen ? COLORS.texte : COLORS.doux });
    }
  });
  return { marks, x, band };
}

/** Graphique à l'écran. `read` : période survolée (null : sortie) ; `pick` : période choisie. */
export function dotsSvg(chart: Dots, width: number, height: number, read: (id: string | null) => void, pick: (id: string) => void): SVGSVGElement {
  const { marks, x, band } = layout(chart, width, height, 12);
  const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "surprise" });
  for (const mark of marks) {
    if (mark.kind === "rect") root.append(svg("rect", { x: mark.x, y: mark.y, width: mark.w, height: mark.h, fill: screenColor(mark.color) }));
    if (mark.kind === "line") {
      root.append(svg("line", { x1: mark.x1, x2: mark.x2, y1: mark.y1, y2: mark.y2, stroke: screenColor(mark.color), "stroke-width": mark.width }));
    }
    if (mark.kind === "dot") {
      root.append(svg("circle", { cx: mark.x, cy: mark.y, r: mark.r, fill: screenColor(mark.fill), stroke: screenColor(mark.stroke), "stroke-width": 2 }));
    }
    if (mark.kind === "text") {
      const style = `fill: ${screenColor(mark.color)}`;
      root.append(svg("text", { x: mark.x, y: mark.y, "text-anchor": mark.anchor, style }, mark.text));
    }
  }
  chart.dots.forEach((dot, i) => {
    const hit = svg("rect", { x: x(i) - band / 2, y: 0, width: band, height, fill: "transparent", class: "surprise__hit" });
    hit.addEventListener("pointerenter", () => read(dot.id));
    hit.addEventListener("click", () => pick(dot.id));
    root.append(hit);
  });
  root.addEventListener("pointerleave", () => read(null));
  return root;
}

export function drawDots(ctx: CanvasRenderingContext2D, chart: Dots, box: { left: number; top: number; width: number; height: number }, font: number): void {
  ctx.save();
  ctx.translate(box.left, box.top);
  ctx.font = `${font}px ${SANS}`;
  for (const mark of layout(chart, box.width, box.height, font).marks) {
    if (mark.kind === "rect") {
      ctx.fillStyle = mark.color;
      ctx.fillRect(mark.x, mark.y, mark.w, mark.h);
    } else if (mark.kind === "text") {
      ctx.fillStyle = mark.color;
      ctx.textAlign = mark.anchor === "middle" ? "center" : "left";
      ctx.fillText(mark.text, mark.x, mark.y);
    } else {
      ctx.beginPath();
      ctx.lineWidth = mark.kind === "line" ? mark.width : 2;
      if (mark.kind === "line") {
        ctx.strokeStyle = mark.color;
        ctx.moveTo(mark.x1, mark.y1);
        ctx.lineTo(mark.x2, mark.y2);
      } else {
        ctx.strokeStyle = mark.stroke;
        ctx.fillStyle = mark.fill;
        ctx.arc(mark.x, mark.y, mark.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}
