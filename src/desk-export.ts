// Exports de la fenêtre « Conjoncture », dessinés en canvas :
// - carte de conjoncture : image paysage (PNG) ;
// - journal de prévisions, règle de Taylor, carte d'Europe, banques centrales, dette, simulateur : images paysage (PNG) ;
// - fiche pays : page A4 (JPEG, mise en PDF par Rust ; PNG pour « Copier »).

import { COLORS, drawChartOnCanvas, niceScale, type ChartSeries } from "./chart";
import { SANS, encode, fitText, savePdfPages, wrap, type Encoding } from "./export";
import { formatNumber } from "./format";
import { locale, t } from "./i18n";
import type { Display } from "./indicators";
import { PART_COLORS, drawStacked, type Stacked } from "./stacked";

/** Couleurs des cinq classes de rang (mêmes valeurs que --rang-0 à --rang-4 dans desk.css). */
export const RANK_COLORS = ["#3b78c4", "#2e4a69", "#2a2e32", "#6d4736", "#d2693f"];

/** Canvas aux dimensions données ; le dessin se fait en unités (pixels ÷ `scale`). */
function canvasOf(width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("dessin impossible");
  ctx.scale(scale, scale);
  ctx.fillStyle = COLORS.sol;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "alphabetic";
  return { canvas, ctx };
}

function longToday(): string {
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" }).format(new Date());
}

/** Marque à gauche, date à droite, filet. `y` : ligne de base. */
function drawBrand(ctx: CanvasRenderingContext2D, left: number, right: number, y: number, size: number): void {
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.accent;
  ctx.font = `600 ${size}px ${SANS}`;
  ctx.fillText("Glaux", left, y);
  const brand = ctx.measureText("Glaux").width;
  ctx.fillStyle = COLORS.doux;
  ctx.font = `${size * 0.6}px ${SANS}`;
  ctx.fillText(t().deskTagline, left + brand + size * 0.4, y - 1);
  ctx.textAlign = "right";
  ctx.fillText(longToday(), right, y - 1);
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(left, y + size * 0.55, right - left, 1.5);
}

/** Pied de page : filet et sources. */
function drawSources(ctx: CanvasRenderingContext2D, text: string, left: number, right: number, y: number, size: number): void {
  ctx.fillStyle = COLORS.trait;
  ctx.fillRect(left, y - size * 1.8, right - left, 1.5);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.doux;
  ctx.font = `${size}px ${SANS}`;
  ctx.fillText(text, left, y);
}

// ---------- Carte ----------

export type MapImageRow = {
  label: string;
  /** Intertitre au-dessus de cette ligne (première ligne d'un thème). */
  theme?: string;
  cells: { text: string; span: number; rank: number | null }[];
};

export type MapImage = {
  title: string;
  subtitle: string;
  columns: { month: string; year?: string }[];
  rows: MapImageRow[];
  legend: string;
  source: string;
};

export async function renderMapImage(map: MapImage): Promise<Uint8Array> {
  const [width, left, right] = [1200, 48, 1152];
  const [rowHeight, themeHeight, tableTop, gap] = [27, 27, 172, 3];
  const themes = map.rows.filter((row) => row.theme).length;
  const tableHeight = map.rows.length * rowHeight + themes * themeHeight;
  const height = tableTop + tableHeight + 96;
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);

  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 27px ${SANS}`;
  ctx.fillText(map.title, left, 100);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `14px ${SANS}`;
  ctx.fillText(map.subtitle, left, 123);

  const names = 206;
  const columnWidth = (right - left - names) / map.columns.length;
  const xOf = (column: number) => left + names + column * columnWidth;
  ctx.textAlign = "center";
  map.columns.forEach(({ month, year }, k) => {
    const x = xOf(k) + columnWidth / 2;
    if (year) {
      ctx.fillStyle = COLORS.accent;
      ctx.font = `11px ${SANS}`;
      ctx.fillText(year, x, tableTop - 22);
    }
    ctx.fillStyle = COLORS.doux;
    ctx.font = `12.5px ${SANS}`;
    ctx.fillText(month, x, tableTop - 7);
  });

  let y = tableTop;
  for (const row of map.rows) {
    if (row.theme) {
      ctx.textAlign = "left";
      ctx.fillStyle = COLORS.accent;
      ctx.font = `600 11.5px ${SANS}`;
      ctx.fillText(row.theme, left, y + themeHeight - 9);
      y += themeHeight;
    }
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.texte;
    ctx.font = `14px ${SANS}`;
    ctx.fillText(fitText(ctx, row.label, names - 12), left, y + 18);
    let column = 0;
    ctx.textAlign = "center";
    for (const cell of row.cells) {
      const [x, w] = [xOf(column) + gap / 2, cell.span * columnWidth - gap];
      if (cell.rank === null) {
        ctx.strokeStyle = COLORS.trait;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + gap / 2 + 0.5, w - 1, rowHeight - gap - 1);
      } else {
        ctx.fillStyle = RANK_COLORS[cell.rank];
        ctx.fillRect(x, y + gap / 2, w, rowHeight - gap);
      }
      ctx.fillStyle = cell.rank === null ? COLORS.doux : COLORS.texte;
      ctx.font = `${cell.rank === 4 ? "600 " : ""}13px ${SANS}`;
      ctx.fillText(cell.text, x + w / 2, y + 18);
      column += cell.span;
    }
    y += rowHeight;
  }

  // Légende : les cinq classes, dans l'ordre.
  y += 26;
  ctx.textAlign = "left";
  ctx.font = `13px ${SANS}`;
  ctx.fillStyle = COLORS.doux;
  ctx.fillText(map.legend, left, y);
  let x = left + ctx.measureText(map.legend).width + 16;
  t().ranks.forEach((name, k) => {
    ctx.fillStyle = RANK_COLORS[k];
    ctx.fillRect(x, y - 10, 16, 11);
    ctx.fillStyle = COLORS.doux;
    ctx.fillText(name, x + 22, y);
    x += 22 + ctx.measureText(name).width + 18;
  });
  drawSources(ctx, map.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Journal de prévisions ----------

export type JournalImage = {
  title: string;
  score: string;
  detail: string;
  /** Colonnes après le nom. */
  columns: string[];
  rows: { name: string; cells: string[]; closer: boolean | null }[];
  /** « 14 prévisions les plus récentes sur 30 » (vide : toutes). */
  note: string;
  source: string;
};

/** Position de l'écart parmi les colonnes : en évidence si la prévision fait mieux que « rien ne change ». */
const GAP_COLUMN = 4;

export async function renderJournalImage(image: JournalImage): Promise<Uint8Array> {
  const [width, left, right, rowHeight, tableTop] = [1200, 48, 1152, 34, 224];
  const height = Math.max(675, tableTop + image.rows.length * rowHeight + 90);
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 27px ${SANS}`;
  ctx.fillText(image.title, left, 104);
  ctx.fillStyle = COLORS.accent;
  ctx.font = `600 18px ${SANS}`;
  ctx.fillText(image.score, left, 138);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `14px ${SANS}`;
  wrap(ctx, image.detail, right - left, 2).forEach((line, k) => ctx.fillText(line, left, 161 + k * 19));

  const step = 128;
  const edges = image.columns.map((_, k) => right - (image.columns.length - 1 - k) * step);
  ctx.textAlign = "right";
  ctx.font = `12.5px ${SANS}`;
  image.columns.forEach((name, k) => ctx.fillText(name, edges[k], tableTop - 10));
  const names = edges[0] - step + 24 - left;
  image.rows.forEach((row, index) => {
    const y = tableTop + index * rowHeight;
    ctx.fillStyle = COLORS.trait;
    ctx.fillRect(left, y, right - left, 1);
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.texte;
    ctx.font = `14.5px ${SANS}`;
    ctx.fillText(fitText(ctx, row.name, names), left, y + 22);
    ctx.textAlign = "right";
    row.cells.forEach((cell, k) => {
      const closer = k === GAP_COLUMN && row.closer === true;
      ctx.fillStyle = closer ? COLORS.accent : k === 1 ? COLORS.texte : COLORS.doux;
      ctx.font = `${closer || k === 1 ? "600 " : ""}14.5px ${SANS}`;
      ctx.fillText(cell, edges[k], y + 22);
    });
  });
  if (image.note) {
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.doux;
    ctx.font = `12.5px ${SANS}`;
    ctx.fillText(image.note, left, tableTop + image.rows.length * rowHeight + 20);
  }
  drawSources(ctx, image.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Règle de Taylor ----------

export type TaylorImage = {
  title: string;
  result: string;
  comparison: string;
  /** Hypothèses du calcul : sans elles, le chiffre ne veut rien dire. */
  assumptions: string;
  legend: string;
  display: Display;
  months: number;
  series: ChartSeries[];
  source: string;
};

export async function renderTaylorImage(image: TaylorImage): Promise<Uint8Array> {
  const [width, height, left, right] = [1200, 675, 48, 1152];
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 27px ${SANS}`;
  ctx.fillText(image.title, left, 104);
  ctx.fillStyle = COLORS.accent;
  ctx.font = `600 20px ${SANS}`;
  ctx.fillText(image.result, left, 138);
  const start = left + ctx.measureText(image.result).width;
  ctx.fillStyle = COLORS.texte;
  ctx.font = `16px ${SANS}`;
  ctx.fillText(fitText(ctx, image.comparison, right - start), start, 138);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `13.5px ${SANS}`;
  wrap(ctx, image.assumptions, right - left, 2).forEach((line, k) => ctx.fillText(line, left, 163 + k * 19));
  ctx.textAlign = "right";
  ctx.fillText(image.legend, right, 218);
  drawChartOnCanvas(
    ctx,
    image.series,
    image.display,
    image.months,
    { left, top: 236, width: right - left - 8, height: 344 },
    `13px ${SANS}`,
    { line: 3.5, dot: 5.5, labelGap: 24, grid: 1 },
  );
  drawSources(ctx, image.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Carte d'Europe ----------

export type EuropeImage = {
  title: string;
  note: string;
  shapes: { w: number; h: number; eu: Record<string, string>; others: string };
  /** Couleur de chaque pays (absent : pas de chiffre). */
  fill: Map<string, string>;
  rows: { name: string; value: string; color: string }[];
  legend: { name: string; color: string }[];
  source: string;
};

export async function renderEuropeImage(image: EuropeImage): Promise<Uint8Array> {
  const [width, height, left, right] = [1200, 800, 48, 1152];
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 25px ${SANS}`;
  const lines = wrap(ctx, image.title, right - left, 2);
  lines.forEach((line, k) => ctx.fillText(line, left, 100 + k * 31));
  let top = 100 + lines.length * 31;
  if (image.note) {
    ctx.fillStyle = COLORS.doux;
    ctx.font = `14px ${SANS}`;
    ctx.fillText(image.note, left, top - 6);
    top += 18;
  }

  // Carte : même cadrage qu'à l'écran.
  const [mapHeight, mapWidth] = [height - 56 - top, 620];
  const scale = Math.min(mapWidth / (image.shapes.w - 40), mapHeight / (image.shapes.h - 40));
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, mapWidth, mapHeight);
  ctx.clip();
  ctx.translate(left, top);
  ctx.scale(scale, scale);
  ctx.translate(-40, 0);
  ctx.strokeStyle = COLORS.sol;
  ctx.lineWidth = 1;
  ctx.fillStyle = "#2a2e32";
  const others = new Path2D(image.shapes.others);
  ctx.fill(others);
  ctx.stroke(others);
  for (const [code, d] of Object.entries(image.shapes.eu)) {
    const path = new Path2D(d);
    ctx.fillStyle = image.fill.get(code) ?? COLORS.gris;
    ctx.fill(path);
    ctx.stroke(path);
  }
  ctx.restore();

  // Classement, sur deux colonnes.
  const [x0, column, gap] = [left + mapWidth + 34, 210, 24];
  const half = Math.ceil(image.rows.length / 2);
  const step = Math.min(34, (mapHeight - 60) / half);
  image.rows.forEach((row, k) => {
    const x = x0 + Math.floor(k / half) * (column + gap);
    const y = top + 20 + (k % half) * step;
    ctx.fillStyle = row.color;
    ctx.fillRect(x, y - 10, 11, 11);
    ctx.fillStyle = COLORS.texte;
    ctx.font = `15px ${SANS}`;
    ctx.textAlign = "left";
    ctx.fillText(row.name, x + 19, y);
    ctx.textAlign = "right";
    ctx.font = `600 15px ${SANS}`;
    ctx.fillText(row.value, x + column, y);
  });
  const cell = (2 * column + gap) / image.legend.length;
  ctx.textAlign = "left";
  image.legend.forEach((key, k) => {
    const x = x0 + k * cell;
    const y = top + mapHeight - 28;
    ctx.fillStyle = key.color;
    ctx.fillRect(x, y, cell, 9);
    ctx.fillStyle = COLORS.doux;
    ctx.font = `12px ${SANS}`;
    ctx.fillText(key.name, x, y + 26);
  });
  drawSources(ctx, image.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Tableau des images (banques centrales, dette) ----------

type TableRows = { head: string[]; rows: { cells: string[]; color: string }[] };

/** `ends` : bord droit des colonnes après le nom ; `keyed` : colonne précédée d'un carré de couleur. */
function drawTable(
  ctx: CanvasRenderingContext2D,
  table: TableRows,
  ends: number[],
  keyed: number,
  frame: { left: number; top: number; bottom: number },
): void {
  const { left, top, bottom } = frame;
  const columns = [left, ...ends.map((x) => left + x)];
  ctx.fillStyle = COLORS.doux;
  ctx.font = `12px ${SANS}`;
  table.head.forEach((name, k) => {
    ctx.textAlign = k === 0 ? "left" : "right";
    ctx.fillText(name, columns[k], top);
  });
  const step = (bottom - top) / table.rows.length;
  table.rows.forEach(({ cells, color }, i) => {
    const y = top + 14 + i * step;
    ctx.fillStyle = COLORS.trait;
    ctx.fillRect(left, y - 5, columns[columns.length - 1] - left, 1);
    const base = y + step / 2;
    cells.forEach((cell, k) => {
      ctx.textAlign = k === 0 ? "left" : "right";
      ctx.fillStyle = k < 2 ? COLORS.texte : COLORS.doux;
      ctx.font = `${k === 1 ? "600 " : ""}15px ${SANS}`;
      ctx.fillText(cell, columns[k], base);
      if (k !== keyed) return;
      ctx.fillStyle = color;
      ctx.fillRect(columns[k] - ctx.measureText(cell).width - 18, base - 10, 10, 10);
    });
  });
}

// ---------- Banques centrales ----------

export type BanksImage = {
  title: string;
  note: string;
  head: string[];
  rows: { cells: string[]; color: string }[];
  chartTitle: string;
  chartNote: string;
  bars: { date: number; value: number; color: string }[];
  /** Mouvement d'un jour ordinaire, dans les deux sens. */
  ordinary: number;
  legend: { name: string; color: string }[];
  band: string;
  score: string;
  source: string;
};

export async function renderBanksImage(image: BanksImage): Promise<Uint8Array> {
  const [width, height, left, right] = [1200, 760, 48, 1152];
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 25px ${SANS}`;
  ctx.fillText(fitText(ctx, image.title, right - left), left, 102);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `15px ${SANS}`;
  ctx.fillText(fitText(ctx, image.note, right - left), left, 129);

  const top = 172;
  drawTable(ctx, image, [196, 286, 412, 520], 2, { left, top, bottom: height - 74 });

  // Réactions : une barre par réunion, sur la bande d'un jour ordinaire.
  const [x0, x1, y0, y1] = [left + 572, right - 34, 232, height - 176];
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 18px ${SANS}`;
  ctx.fillText(image.chartTitle, x0, top + 2);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `14px ${SANS}`;
  ctx.fillText(image.chartNote, x0, top + 26);
  const scale = niceScale([...image.bars.map((b) => b.value), 0, image.ordinary, -image.ordinary], 0, 5);
  const y = (v: number) => y0 + ((scale.hi - v) / (scale.hi - scale.lo)) * (y1 - y0);
  ctx.fillStyle = COLORS.creux;
  ctx.fillRect(x0, y(image.ordinary), x1 - x0, y(-image.ordinary) - y(image.ordinary));
  ctx.font = `13px ${SANS}`;
  for (const tick of scale.ticks) {
    ctx.fillStyle = tick === 0 ? COLORS.gris : COLORS.trait;
    ctx.fillRect(x0, y(tick), x1 - x0, 1);
    ctx.fillStyle = COLORS.doux;
    ctx.fillText(formatNumber(tick, 0, true), x1 + 8, y(tick) + 4);
  }
  const band = (x1 - x0) / image.bars.length;
  image.bars.forEach((bar, i) => {
    const x = x0 + (i + 0.18) * band;
    const [a, b] = [y(Math.max(0, bar.value)), y(Math.min(0, bar.value))];
    ctx.fillStyle = bar.color;
    ctx.fillRect(x, a, band * 0.64, Math.max(1.5, b - a));
    if (bar.date !== image.bars[i - 1]?.date && i + 2 < image.bars.length) {
      ctx.fillStyle = COLORS.doux;
      ctx.fillText(String(bar.date), x, y1 + 20);
    }
  });
  let x = x0;
  for (const { name, color } of [...image.legend, { name: image.band, color: COLORS.creux }]) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y1 + 38, 11, 11);
    ctx.fillStyle = COLORS.doux;
    ctx.fillText(name, x + 17, y1 + 48);
    x += ctx.measureText(name).width + 33;
  }
  wrap(ctx, image.score, right - x0, 3).forEach((line, k) => ctx.fillText(line, x0, y1 + 78 + k * 18));
  drawSources(ctx, image.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Dette publique ----------

export type DebtImage = TableRows & {
  title: string;
  note: string;
  chartTitle: string;
  /** Les trois réglages, une ligne chacun. */
  assumptions: string[];
  series: ChartSeries[];
  display: Display;
  tiles: [string, string][];
  limits: string;
  source: string;
};

export async function renderDebtImage(image: DebtImage): Promise<Uint8Array> {
  const [width, height, left, right] = [1200, 730, 48, 1152];
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 24px ${SANS}`;
  ctx.fillText(fitText(ctx, image.title, right - left), left, 102);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `15px ${SANS}`;
  ctx.fillText(fitText(ctx, image.note, right - left), left, 129);
  const top = 172;
  drawTable(ctx, image, [178, 246, 312, 392, 476, 544, 620], 7, { left, top, bottom: 540 });

  const x0 = left + 668;
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 18px ${SANS}`;
  ctx.fillText(image.chartTitle, x0, top + 2);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `14px ${SANS}`;
  image.assumptions.forEach((line, k) => ctx.fillText(line, x0, top + 27 + k * 19));
  const frame = { left: x0, top: top + 84, width: right - x0, height: 284 };
  drawChartOnCanvas(ctx, image.series, image.display, 240, frame, `13px ${SANS}`, { line: 2.5, dot: 5, labelGap: 20 });

  // Résultats, sur toute la largeur.
  const column = (right - left) / image.tiles.length;
  image.tiles.forEach(([value, text], k) => {
    const x = left + k * column;
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.texte;
    ctx.font = `600 26px ${SANS}`;
    ctx.fillText(value, x, 606);
    ctx.fillStyle = COLORS.doux;
    ctx.font = `14px ${SANS}`;
    wrap(ctx, text, column - 28, 2).forEach((line, n) => ctx.fillText(line, x, 628 + n * 18));
  });
  ctx.font = `12px ${SANS}`;
  ctx.fillText(fitText(ctx, image.limits, right - left), left, 674);
  drawSources(ctx, image.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Simulateur d'inflation ----------

export type SimulatorImage = {
  title: string;
  assumptions: string;
  comparison: string;
  chart: Stacked;
  /** Noms des composantes, puis du trait. */
  parts: string[];
  line: string;
  /** Légende de la trajectoire de la BCE (vide : pas affichée). */
  ecb: string;
  source: string;
};

export async function renderSimulatorImage(image: SimulatorImage): Promise<Uint8Array> {
  const [width, height, left, right] = [1200, 720, 48, 1152];
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 26px ${SANS}`;
  ctx.fillText(fitText(ctx, image.title, right - left), left, 102);
  ctx.font = `16px ${SANS}`;
  ctx.fillText(fitText(ctx, image.assumptions, right - left), left, 131);
  ctx.fillStyle = COLORS.doux;
  ctx.fillText(fitText(ctx, image.comparison, right - left), left, 155);
  drawStacked(ctx, image.chart, { left, top: 178, width: right - left, height: 438 }, 14);

  // Légende : pavés des composantes, traits du total et de la BCE.
  let x = left;
  ctx.textAlign = "left";
  ctx.font = `14px ${SANS}`;
  const keys = [
    ...image.parts.map((name, k) => ({ name, color: PART_COLORS[k], bar: false })),
    { name: image.line, color: COLORS.texte, bar: true },
    ...(image.ecb ? [{ name: image.ecb, color: COLORS.extreme, bar: true }] : []),
  ];
  for (const { name, color, bar } of keys) {
    ctx.fillStyle = color;
    ctx.fillRect(x, bar ? 635 : 630, bar ? 18 : 11, bar ? 3 : 11);
    x += bar ? 25 : 18;
    ctx.fillStyle = COLORS.doux;
    ctx.fillText(name, x, 640);
    x += ctx.measureText(name).width + 24;
  }
  drawSources(ctx, image.source, left, right, height - 16, 12);
  return encode(canvas, "png");
}

// ---------- Fiche pays ----------

export type SheetChart = { title: string; value: string; display: Display; series: ChartSeries[] };

export type SheetPage = {
  title: string;
  subtitle: string;
  facts: string[];
  /** En-têtes des colonnes, puis lignes (la première colonne est le nom). */
  columns: string[];
  rows: { cells: string[]; theme?: string }[];
  charts: SheetChart[];
  /** « Pointillés : zone euro. Rang : 1… », sur sa propre ligne (vide : fiche de la zone euro). */
  note: string;
  source: string;
};

const CHART_MONTHS = 60;

/** Page A4 (210 × 297 mm) : l'essentiel en phrases, le tableau, quatre courbes sur 5 ans. */
export async function renderSheetPage(page: SheetPage, encoding: Encoding): Promise<Uint8Array> {
  const [width, height, left, right] = [827, 1169.5, 56, 771];
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 62, 26);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.texte;
  ctx.font = `600 34px ${SANS}`;
  ctx.fillText(page.title, left, 124);
  ctx.fillStyle = COLORS.doux;
  ctx.font = `13px ${SANS}`;
  ctx.textAlign = "right";
  ctx.fillText(page.subtitle, right, 124);

  // L'essentiel, une puce par phrase.
  let y = 156;
  ctx.textAlign = "left";
  for (const fact of page.facts) {
    ctx.font = `14.5px ${SANS}`;
    ctx.fillStyle = COLORS.accent;
    ctx.fillRect(left, y - 7, 5, 5);
    ctx.fillStyle = COLORS.texte;
    for (const line of wrap(ctx, fact, right - left - 18, 3)) {
      ctx.fillText(line, left + 18, y);
      y += 20;
    }
    y += 5;
  }

  // Tableau : nom à gauche, colonnes alignées à droite.
  y += 14;
  const edges = page.columns.map((_, k) => (k === 0 ? left : right - (page.columns.length - 1 - k) * 98));
  ctx.font = `12px ${SANS}`;
  ctx.fillStyle = COLORS.doux;
  page.columns.forEach((name, k) => {
    ctx.textAlign = k === 0 ? "left" : "right";
    ctx.fillText(name, edges[k], y);
  });
  y += 7;
  const rowHeight = 23.5;
  for (const row of page.rows) {
    ctx.fillStyle = row.theme ? COLORS.accent : COLORS.trait;
    ctx.fillRect(left, y, right - left, 1);
    row.cells.forEach((cell, k) => {
      ctx.textAlign = k === 0 ? "left" : "right";
      ctx.fillStyle = k <= 1 ? COLORS.texte : COLORS.doux;
      ctx.font = `${k === 1 ? "600 " : ""}13px ${SANS}`;
      ctx.fillText(cell, edges[k], y + 16.5);
    });
    y += rowHeight;
  }

  // Quatre courbes, sur la place qui reste.
  const bottom = height - (page.note ? 76 : 62);
  const top = y + 24;
  const [gapX, gapY] = [34, 22];
  const [w, h] = [(right - left - gapX) / 2, (bottom - top - gapY) / 2];
  page.charts.slice(0, 4).forEach((chart, k) => {
    const [x0, y0] = [left + (k % 2) * (w + gapX), top + Math.floor(k / 2) * (h + gapY)];
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.texte;
    ctx.font = `600 13.5px ${SANS}`;
    ctx.fillText(chart.title, x0, y0 + 12);
    ctx.textAlign = "right";
    ctx.fillStyle = COLORS.accent;
    ctx.fillText(chart.value, x0 + w, y0 + 12);
    drawChartOnCanvas(
      ctx,
      chart.series,
      chart.display,
      CHART_MONTHS,
      { left: x0, top: y0 + 28, width: w - 6, height: h - 28 - 24 },
      `10.5px ${SANS}`,
      { line: 2, dot: 3.5, labelGap: 17, grid: 1 },
    );
  });
  // Deux lignes : sur une seule, le bas de page sortait de la feuille.
  drawSources(ctx, page.note || page.source, left, right, height - (page.note ? 42 : 28), 10.5);
  if (page.note) ctx.fillText(page.source, left, height - 26);
  return encode(canvas, encoding);
}

/** Enregistre la fiche (PDF A4, Images › Glaux). Renvoie le chemin du fichier. */
export function saveSheetPdf(page: Uint8Array, country: string | undefined): Promise<string> {
  return savePdfPages("save_sheet", [page], { "x-country": country ?? "" });
}
