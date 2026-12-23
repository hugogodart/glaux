import type { Lang } from "./i18n";

// Données reçues du cœur Rust (voir src-tauri/src/store.rs et data.rs).

export type Observation = { date: string; value: number };

export type IndicatorView = {
  id: string;
  /** Vrai pour un indicateur calculé par Glaux (taux réel, pente). */
  derived: boolean;
  /** Groupe affiché sur une seule ligne (ex. « yields » : taux à 10 ans Allemagne, France, Italie). */
  group: string | null;
  latest: Observation | null;
  /** Valeur un mois plus tôt (base de la variation). */
  reference: Observation | null;
  /** Taux directeur : date d'entrée en vigueur de la valeur actuelle. */
  since: string | null;
  /** Mini-courbe : la dernière année, points équidistants. */
  spark: number[];
  /** PIB sur 1 trimestre : croissance sur 1 an du même trimestre (affichée à la place de la variation). */
  annual?: Observation;
};

/** Une ligne du panneau : indicateur ou groupe (« yields », « spreads », « curve »), dans l'ordre choisi. */
/** Rubrique d'une ligne : zone euro seulement, zone euro ou par pays, calculée par Glaux. */
export type Section = "euro" | "country" | "derived" | "us";

export type RowView = {
  id: string;
  /** Rubrique de la ligne (dans cet ordre dans le panneau). */
  section: Section;
  /** Masquée par l'utilisateur (écran « Indicateurs affichés »). */
  hidden: boolean;
};

/** Dates à venir (« 2026-12-17 »), aujourd'hui compris, définies dans src-tauri/src/agenda.rs. */
export type AgendaData = { ecb: string[]; hicp: string[]; gdp: string[] };

/** Taux de dépôt décidé mais pas encore en vigueur (src-tauri/src/key_rates.rs). */
export type AnnouncedRate = { decided: string; effective: string; value: number };

/** Prévision annuelle d'un indicateur ; `previous` : celle de l'édition précédente. */
export type Forecast = { indicator: string; year: number; value: number; previous: number | null };

/** Prévisions de la BCE (« ecb ») ou enquête auprès des prévisionnistes (« spf »). */
export type ForecastSet = {
  source: "ecb" | "spf";
  /** « 2026-12 » ou « 2026-Q4 ». */
  edition: string;
  previousEdition: string | null;
  values: Forecast[];
};

export type DashboardView = {
  indicators: IndicatorView[];
  /** Lignes du panneau dans l'ordre choisi, masquées comprises. */
  rows: RowView[];
  /** Pays affichés dans chaque ligne à choix (1 à 3) : { yields: ["yield_de", …], spreads: ["spread_fr", …] }. */
  selections: Record<string, string[]>;
  /** Pays choisi pour les indicateurs « zone euro ou par pays » (ex. { hicp: "fr" }) ; absent : zone euro. */
  countries: Record<string, string>;
  /** Dernière actualisation complète réussie (millisecondes). */
  updatedAt: number | null;
  refreshing: boolean;
  error: string | null;
  agenda: AgendaData;
  /** Taux de dépôt annoncé, en attente de sa date d'effet (null : rien en attente). */
  announced: AnnouncedRate | null;
  /** Prévisions pour la zone euro, à partir de l'année en cours. */
  forecasts: ForecastSet[];
  /** Notifications activées. */
  notifications: boolean;
  /** Refus ou erreur de macOS pour les notifications (null si tout va bien). */
  notificationError: string | null;
  /** Langue de Glaux : langue du système ou choix enregistré. */
  language: Lang;
  /** Version installée (ex. « 0.1.0 »). */
  version: string;
  /** Nouvelle version disponible (null : à jour). */
  update: string | null;
  /** Mise à jour en cours de téléchargement / d'installation. */
  updating: boolean;
  /** Échec de la dernière tentative de mise à jour. */
  updateError: string | null;
  /** Premier lancement : écran d'accueil à afficher. */
  welcome: boolean;
  /** Glaux s'ouvre au démarrage de la session. */
  autostart: boolean;
};

/** Note macro mensuelle (src-tauri/src/note.rs). */
export type NoteFigure = { label: string; value: string; date: string; change: string | null };

export type NoteSection = {
  id: "prices" | "rates" | "activity" | "markets";
  title: string;
  figures: NoteFigure[];
  sentences: string[];
};

export type NoteView = {
  /** « 2026-12 » : clé de l'analyse enregistrée. */
  month: string;
  title: string;
  cover: NoteFigure[];
  sections: NoteSection[];
  analysis: string;
  post: string;
  postLimit: number;
};

/** Carte de conjoncture (src-tauri/src/conjuncture.rs). */
export type MapCell = {
  /** « 2026-11 » ou « 2026-Q3 ». */
  period: string;
  /** Colonnes occupées (jusqu'à 3 pour un trimestre). */
  span: number;
  value: number | null;
  /** Rang centile sur la période de référence : 0 (la plus basse) à 1 (la plus haute). */
  rank: number | null;
};

export type MapRow = {
  id: string;
  theme: string;
  cells: MapCell[];
  median: number | null;
  min: number | null;
  max: number | null;
  /** Début réel de la période de référence. */
  from: string | null;
};

export type MapView = { country: string | null; months: string[]; rows: MapRow[] };

/** Fiche pays : comparaisons à la période de `latest`. */
export type CountryValue = { country: string; value: number };

export type SheetRow = {
  id: string;
  theme: string;
  latest: Observation | null;
  previous: Observation | null;
  /** Zone euro, ou pays de comparaison. */
  reference: number | null;
  rank: number | null;
  compared: number;
  highest: CountryValue | null;
  lowest: CountryValue | null;
};

export type SheetView = { country: string | null; compare: string | null; rows: SheetRow[] };

/** Journal de prévisions (src-tauri/src/journal.rs). */
export type JournalEntry = {
  id: number;
  /** Jour de la prévision. */
  made: string;
  series: string;
  period: string;
  value: number;
  reason: string;
  /** Dernier chiffre connu ce jour-là. */
  known: Observation;
  /** Premier chiffre publié (date : jour où Glaux l'a reçu). */
  actual: Observation | null;
};

export type JournalChoice = { series: string; country: string | null; periods: string[]; latest: Observation };

export type JournalView = {
  entries: JournalEntry[];
  removable: number[];
  choices: JournalChoice[];
  score: { checked: number; error: number; knownError: number; closer: number; ties: number } | null;
};

/** « Quoi de neuf » : une publication, une révision, un taux décidé ou de nouvelles prévisions. */
export type News = {
  /** Secondes Unix. */
  at: number;
  kind: "new" | "revised" | "announced" | "forecast";
  id: string;
  date: string;
  value: number | null;
  previous: number | null;
};
