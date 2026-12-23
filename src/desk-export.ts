// Exports de la fenêtre « Conjoncture », dessinés en canvas :
// - carte de conjoncture : image paysage (PNG) ;
// - journal de prévisions : image paysage (PNG) ;
// - fiche pays : page A4 (JPEG, mise en PDF par Rust ; PNG pour « Copier »).

import { COLORS, drawChartOnCanvas, type ChartSeries } from "./chart";
import { SANS, SERIF, encode, fitText, savePdfPages, wrap, type Encoding } from "./export";
import { locale, t } from "./i18n";
import type { Display } from "./indicators";

/** Couleurs des cinq classes de rang (mêmes valeurs que --rang-0 à --rang-4 dans desk.css). */
export const RANK_COLORS = ["#2f6497", "#26476b", "#1c2a3f", "#665a38", "#c9a24a"];

/** Canvas aux dimensions données ; le dessin se fait en unités (pixels ÷ `scale`). */
function canvasOf(width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("dessin impossible");
  ctx.scale(scale, scale);
  ctx.fillStyle = COLORS.nuit;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "alphabetic";
  return { canvas, ctx };
}

function longToday(): string {
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" }).format(new Date());
}

/** Marque à gauche, date à droite, filet or. `y` : ligne de base. */
function drawBrand(ctx: CanvasRenderingContext2D, left: number, right: number, y: number, size: number): void {
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.or;
  ctx.font = `600 ${size}px ${SERIF}`;
  ctx.fillText("Glaux", left, y);
  const brand = ctx.measureText("Glaux").width;
  ctx.fillStyle = COLORS.cremeDoux;
  ctx.font = `${size * 0.6}px ${SANS}`;
  ctx.fillText(t().deskTagline, left + brand + size * 0.4, y - 1);
  ctx.textAlign = "right";
  ctx.fillText(longToday(), right, y - 1);
  ctx.fillStyle = COLORS.or;
  ctx.fillRect(left, y + size * 0.55, right - left, 1.5);
}

/** Pied de page : filet et sources. */
function drawSources(ctx: CanvasRenderingContext2D, text: string, left: number, right: number, y: number, size: number): void {
  ctx.fillStyle = COLORS.ligne;
  ctx.fillRect(left, y - size * 1.8, right - left, 1.5);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.cremeDoux;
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
  ctx.fillStyle = COLORS.creme;
  ctx.font = `600 27px ${SERIF}`;
  ctx.fillText(map.title, left, 100);
  ctx.fillStyle = COLORS.cremeDoux;
  ctx.font = `14px ${SANS}`;
  ctx.fillText(map.subtitle, left, 123);

  const names = 206;
  const columnWidth = (right - left - names) / map.columns.length;
  const xOf = (column: number) => left + names + column * columnWidth;
  ctx.textAlign = "center";
  map.columns.forEach(({ month, year }, k) => {
    const x = xOf(k) + columnWidth / 2;
    if (year) {
      ctx.fillStyle = COLORS.or;
      ctx.font = `11px ${SANS}`;
      ctx.fillText(year, x, tableTop - 22);
    }
    ctx.fillStyle = COLORS.cremeDoux;
    ctx.font = `12.5px ${SANS}`;
    ctx.fillText(month, x, tableTop - 7);
  });

  let y = tableTop;
  for (const row of map.rows) {
    if (row.theme) {
      ctx.textAlign = "left";
      ctx.fillStyle = COLORS.or;
      ctx.font = `600 11.5px ${SANS}`;
      ctx.fillText(row.theme.toUpperCase(), left, y + themeHeight - 9);
      y += themeHeight;
    }
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.creme;
    ctx.font = `14px ${SANS}`;
    ctx.fillText(fitText(ctx, row.label, names - 12), left, y + 18);
    let column = 0;
    ctx.textAlign = "center";
    for (const cell of row.cells) {
      const [x, w] = [xOf(column) + gap / 2, cell.span * columnWidth - gap];
      if (cell.rank === null) {
        ctx.strokeStyle = COLORS.ligne;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + gap / 2 + 0.5, w - 1, rowHeight - gap - 1);
      } else {
        ctx.fillStyle = RANK_COLORS[cell.rank];
        ctx.fillRect(x, y + gap / 2, w, rowHeight - gap);
      }
      ctx.fillStyle = cell.rank === 4 ? COLORS.nuit : cell.rank === null ? COLORS.cremeDoux : COLORS.creme;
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
  ctx.fillStyle = COLORS.cremeDoux;
  ctx.fillText(map.legend, left, y);
  let x = left + ctx.measureText(map.legend).width + 16;
  t().ranks.forEach((name, k) => {
    ctx.fillStyle = RANK_COLORS[k];
    ctx.fillRect(x, y - 10, 16, 11);
    ctx.fillStyle = COLORS.cremeDoux;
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

/** Position de l'écart parmi les colonnes : en or si la prévision fait mieux que « rien ne change ». */
const GAP_COLUMN = 4;

export async function renderJournalImage(image: JournalImage): Promise<Uint8Array> {
  const [width, left, right, rowHeight, tableTop] = [1200, 48, 1152, 34, 224];
  const height = Math.max(675, tableTop + image.rows.length * rowHeight + 90);
  const { canvas, ctx } = canvasOf(width, height, 2);
  drawBrand(ctx, left, right, 46, 28);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.creme;
  ctx.font = `600 27px ${SERIF}`;
  ctx.fillText(image.title, left, 104);
  ctx.fillStyle = COLORS.or;
  ctx.font = `600 18px ${SANS}`;
  ctx.fillText(image.score, left, 138);
  ctx.fillStyle = COLORS.cremeDoux;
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
    ctx.fillStyle = COLORS.ligne;
    ctx.fillRect(left, y, right - left, 1);
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.creme;
    ctx.font = `14.5px ${SANS}`;
    ctx.fillText(fitText(ctx, row.name, names), left, y + 22);
    ctx.textAlign = "right";
    row.cells.forEach((cell, k) => {
      const closer = k === GAP_COLUMN && row.closer === true;
      ctx.fillStyle = closer ? COLORS.or : k === 1 ? COLORS.creme : COLORS.cremeDoux;
      ctx.font = `${closer || k === 1 ? "600 " : ""}14.5px ${SANS}`;
      ctx.fillText(cell, edges[k], y + 22);
    });
  });
  if (image.note) {
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.cremeDoux;
    ctx.font = `12.5px ${SANS}`;
    ctx.fillText(image.note, left, tableTop + image.rows.length * rowHeight + 20);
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
  ctx.fillStyle = COLORS.creme;
  ctx.font = `600 34px ${SERIF}`;
  ctx.fillText(page.title, left, 124);
  ctx.fillStyle = COLORS.cremeDoux;
  ctx.font = `13px ${SANS}`;
  ctx.textAlign = "right";
  ctx.fillText(page.subtitle, right, 124);

  // L'essentiel, une puce par phrase.
  let y = 156;
  ctx.textAlign = "left";
  for (const fact of page.facts) {
    ctx.font = `14.5px ${SANS}`;
    ctx.fillStyle = COLORS.or;
    ctx.fillRect(left, y - 7, 5, 5);
    ctx.fillStyle = COLORS.creme;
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
  ctx.fillStyle = COLORS.cremeDoux;
  page.columns.forEach((name, k) => {
    ctx.textAlign = k === 0 ? "left" : "right";
    ctx.fillText(name, edges[k], y);
  });
  y += 7;
  const rowHeight = 23.5;
  for (const row of page.rows) {
    ctx.fillStyle = row.theme ? COLORS.or : COLORS.ligne;
    ctx.fillRect(left, y, right - left, 1);
    row.cells.forEach((cell, k) => {
      ctx.textAlign = k === 0 ? "left" : "right";
      ctx.fillStyle = k <= 1 ? COLORS.creme : COLORS.cremeDoux;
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
    ctx.fillStyle = COLORS.creme;
    ctx.font = `600 13.5px ${SANS}`;
    ctx.fillText(chart.title, x0, y0 + 12);
    ctx.textAlign = "right";
    ctx.fillStyle = COLORS.or;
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
