// Démo web : remplace « @tauri-apps/api/core » (voir vite.demo.config.ts). Les commandes de Rust
// sont servies par docs/demo/donnees.json, exporté par Glaux lui-même (src-tauri/src/demo.rs) ;
// copies et enregistrements passent par le navigateur du visiteur.

import { parsePeriod } from "../format";
import type {
  Article,
  BanksView,
  DebtArea,
  ComponentsView,
  DashboardView,
  Dated,
  EuropeView,
  MapView,
  News,
  Observation,
  OutlookView,
  SheetView,
  TaylorView,
  TimelineView,
  TodayView,
} from "../types";
import { emitDashboard } from "./event";
import { imagePdf } from "./pdf";

type Points = [string, number][];

type DemoData = {
  /** Jour de l'export (« 2026-12-22 »). */
  date: string;
  view: DashboardView;
  /** Par pays (« fr » ; « » : zone euro). */
  maps: Record<string, MapView>;
  /** « pays/comparaison » : « fr/it », « fr/ » (zone euro), « / ». */
  sheets: Record<string, SheetView>;
  taylor?: TaylorView;
  today?: TodayView;
  press?: Dated<Article[]> | null;
  europe?: Dated<EuropeView> | null;
  banks?: BanksView | null;
  debt?: Dated<DebtArea[]> | null;
  timeline?: Dated<TimelineView> | null;
  components?: Dated<ComponentsView> | null;
  outlook?: OutlookView;
  /** Série mensuelle : tout l'historique ; série quotidienne : une liste par période. */
  histories: Record<string, Points | Record<string, Points>>;
  news: News[];
};

const data: Promise<DemoData> = fetch("./donnees.json").then((response) => {
  if (!response.ok) throw new Error(`données de la démo introuvables (${response.status})`);
  return response.json() as Promise<DemoData>;
});

/** Jour des données, pour le bandeau. */
export async function demoDate(): Promise<string> {
  return (await data).date;
}

/** Vrai si « Quoi de neuf » a quelque chose à montrer (vide juste après l'installation de Glaux). */
export async function demoHasNews(): Promise<boolean> {
  return (await data).news.length > 0;
}

/** Langue : le même choix que sur le reste du site, sinon celle du navigateur. */
function language(): "fr" | "en" {
  try {
    const saved = localStorage.getItem("glaux-lang");
    if (saved === "fr" || saved === "en") return saved;
  } catch {
    // Stockage indisponible : langue du navigateur.
  }
  return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

async function dashboard(): Promise<DashboardView> {
  return { ...(await data).view, language: language() };
}

export async function switchLanguage(): Promise<void> {
  try {
    localStorage.setItem("glaux-lang", language() === "fr" ? "en" : "fr");
  } catch {
    return;
  }
  emitDashboard(await dashboard());
}

/** Même fenêtre que Rust (data.rs, `history`) : `months` avant la fin de la série, ou avant `until`. */
function history(entry: Points | Record<string, Points> | undefined, months: number, until: string | null): Observation[] {
  if (!entry) return [];
  if (!Array.isArray(entry)) return (entry[String(months)] ?? []).map(([date, value]) => ({ date, value }));
  const last = parsePeriod(until ?? entry[entry.length - 1]?.[0] ?? "");
  if (!last) return [];
  const start = new Date(last.getFullYear(), last.getMonth() - months, 1);
  return entry.flatMap(([date, value]) => {
    const day = parsePeriod(date);
    return day && day >= start && day <= last ? [{ date, value }] : [];
  });
}

function download(bytes: BlobPart, type: string, name: string): string {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type }));
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return name;
}

type Args = Record<string, string | number | boolean | null>;

async function answer(command: string, args: Args, body: Uint8Array | null, headers: Record<string, string>) {
  const demo = await data;
  const country = String(args.country ?? "");
  const bytes = body as unknown as BlobPart;
  switch (command) {
    case "get_dashboard":
      return dashboard();
    case "get_map":
      return demo.maps[country];
    case "get_sheet":
      return demo.sheets[`${country}/${args.compare ?? ""}`];
    case "get_taylor":
      return demo.taylor ?? null;
    case "get_today":
      return demo.today ?? { rows: [], unusual: [], extreme: 0, compared: 0 };
    case "get_press":
      return demo.press ?? null;
    case "get_europe":
      return demo.europe ?? null;
    case "get_debt":
      return demo.debt ?? null;
    case "get_timeline":
      return demo.timeline ?? null;
    case "get_banks":
      return demo.banks ?? null;
    case "get_components":
      return demo.components ?? null;
    case "get_outlook":
      return demo.outlook ?? null;
    case "open_article":
      window.open(String(args.link), "_blank", "noopener,noreferrer");
      return null;
    case "get_news":
      return demo.news;
    case "get_history":
      return history(demo.histories[String(args.id)], Number(args.months), args.until === null ? null : String(args.until));
    case "copy_png":
      return navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
    case "save_png":
      return download(bytes, "image/png", `Glaux_${headers["x-indicator"] === "map" ? "carte" : headers["x-indicator"]}_${demo.date}.png`);
    case "save_sheet": {
      const name = headers["x-country"] || (language() === "fr" ? "zone_euro" : "euro_area");
      return download(imagePdf(body ?? new Uint8Array()), "application/pdf", `Glaux_${name}_${demo.date}.pdf`);
    }
    default:
      return null;
  }
}

export async function invoke<T>(
  command: string,
  args: Args | Uint8Array = {},
  options?: { headers?: Record<string, string> },
): Promise<T> {
  const binary = args instanceof Uint8Array;
  return (await answer(command, binary ? {} : args, binary ? args : null, options?.headers ?? {})) as T;
}
