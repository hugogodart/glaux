// Textes de l'interface, en français et en anglais.
// La langue vient de Rust (langue du système, ou choix enregistré dans prefs.json) ;
// le bouton « English / Français » du panneau la change.
//
// Le dictionnaire anglais a le même type que le français : un texte oublié
// d'un côté empêche la compilation (tsc).

export type Lang = "fr" | "en";

let current: Lang = "fr";

export function lang(): Lang {
  return current;
}

/** Change la langue. Renvoie vrai si elle a changé. */
export function setLang(next: Lang): boolean {
  if (next === current) return false;
  current = next;
  document.documentElement.lang = next;
  return true;
}

/** Locale pour Intl (dates, nombres) : formats européens dans les deux langues. */
export function locale(): string {
  return current === "fr" ? "fr-FR" : "en-GB";
}

/** Espace fine insécable (avant « % » et les unités, en français). */
const NNBSP = " ";

/** « de novembre », mais « d'avril », « d'août », « d'octobre ». */
function deMois(month: string): string {
  return /^[aeiouyàâéèêîôû]/i.test(month) ? `d'${month}` : `de ${month}`;
}

const fr = {
  // En-tête et pied
  tagline: "Zone euro",
  refresh: "Actualiser",
  refreshHint: (keys: string) => `Actualiser (${keys})`,
  excelAria: "Exporter en Excel",
  excelHint: "Exporter toutes les données dans un fichier Excel (Documents › Glaux)",
  excelDone: "Fichier Excel enregistré",
  excelFailed: "Échec de l'export Excel",
  customizeAria: "Choisir les indicateurs",
  enlargePanel: "Agrandir le panneau",
  shrinkPanel: "Réduire le panneau",
  customizeHint: (keys: string) => `Choisir et ordonner les indicateurs (${keys})`,
  quit: "Quitter",
  quitHint: (keys: string) => `Quitter Glaux (${keys})`,
  loading: "Chargement…",
  brandHint: (version: string) => `Glaux ${version} · données de la BCE et d'Eurostat`,
  agendaAria: "Agenda",
  indicatorsAria: "Indicateurs macroéconomiques",
  periodAria: "Période",
  // Langue : le bouton propose l'autre langue, écrite dans cette langue.
  switchLanguage: "English",
  switchLanguageHint: "Switch Glaux to English",

  // Statut (pied du panneau)
  refreshing: "Actualisation…",
  offlineSince: (time: string, today: boolean) =>
    today ? `À actualiser · données de ${time}` : `À actualiser · données du ${time}`,
  partialData: "Données partielles · réessai automatique",
  unreachable: "Sources injoignables · réessai dans 5 min",
  updated: (time: string, today: boolean) => `Mis à jour ${today ? "à" : "le"} ${time}`,
  loadingData: "Chargement des données…",

  // Mises à jour (remplacent le statut quand une nouvelle version existe)
  installUpdate: (version: string) => `Installer la v${version}`,
  installUpdateHint: (version: string) =>
    `Nouvelle version de Glaux (${version}) : cliquer pour l'installer et relancer l'app.`,
  updating: "Mise à jour…",
  updateFailed: (error: string) => `La mise à jour a échoué (${error}). Cliquer pour réessayer.`,

  // Liste
  derivedSection: "Calculés par Glaux",
  usSection: "États-Unis",
  usHint: "Comparés à la zone euro : ouvrez un indicateur, la zone euro est en pointillés.",
  usName: "États-Unis",
  usTagline: "États-Unis",
  /** Légende de la courbe de comparaison : « pointillés : Allemagne ». */
  dashedOf: (name: string) => `pointillés : ${name}`,
  euroSection: "Zone euro",
  euroHint: "Indicateurs de la zone euro dans son ensemble (taux de la BCE, marchés, monnaie et crédit).",
  countrySection: "Zone euro ou par pays",
  countryHint: "Ouvrez un indicateur pour choisir la zone euro ou un pays.",
  countriesSwitch: "Zone euro ou pays affiché sur cette ligne",
  /** Survol d'un pays : « 3,4 % · zone euro 2,9 % ». */
  countryReadout: (value: string, euroName: string, euroValue: string) => `${value} · ${euroName} ${euroValue}`,
  euroDashed: "pointillés : zone euro",
  derivedHint: "Indicateurs calculés à partir des séries de la BCE et d'Eurostat.",
  sparkHint: (low: string, high: string) => `Sur 1 an : plus bas ${low}, plus haut ${high}`,
  /** Sous-titre d'un groupe : unité de ses valeurs (« pb », « % ») et date. */
  groupSub: (unit: string, date: string) => `en ${unit} · ${date}`,
  memberHint: (label: string, value: string, change: string) => `${label} : ${value} (${change})`,

  // Écran « Indicateurs affichés »
  customizeTitle: "Indicateurs affichés",
  customizeHelp: "Cliquer sur une ligne pour l'afficher ou la masquer, la faire glisser pour changer l'ordre.",
  resetLayout: "Par défaut",
  resetLayoutHint: "Revenir à la liste d'origine : tous les indicateurs, dans l'ordre initial",
  keepOne: "Au moins un indicateur reste affiché",
  moveHint: "Glisser pour déplacer (ou ↑ ↓ au clavier)",
  countriesAria: "Pays affichés sur cette ligne",
  countriesFull: "3 pays au maximum : retirez-en un d'abord",
  countriesOne: "Au moins un pays reste affiché",

  // Unités et variations
  percent: (n: string) => `${n}${NNBSP}%`,
  basisPoints: (n: string) => `${n}${NNBSP}pb`,
  bpUnit: "pb",
  /** Variation d'un taux, en points. */
  points: (n: string) => `${n}${NNBSP}pt`,
  change: (text: string) => `${text} sur 1 mois`,
  stable: "stable sur 1 mois",
  changeQuarter: (text: string) => `${text} sur 1 trimestre`,
  stableQuarter: "stable sur 1 trimestre",
  /** Taux de dépôt décidé, pas encore en vigueur : « → 2,75 % le 23 déc. ». */
  announced: (rate: string, date: string) => `→ ${rate} le ${date}`,
  announcedLong: (rate: string, date: string) => `en vigueur, puis ${rate} à partir du ${date}`,
  announcedHint: (rate: string, decided: string, effective: string) =>
    `Décidé par la BCE le ${decided} : le taux de dépôt passe à ${rate} le ${effective}.`,

  // Prévisions (vue détail)
  forecastTitle: "Prévisions (moyenne annuelle)",
  forecastSource: { ecb: "BCE", spf: "Experts" },
  forecastSourceHint: {
    ecb: "Projections des services de l'Eurosystème et de la BCE, publiées 4 fois par an avec la décision sur les taux.",
    spf: "Enquête trimestrielle de la BCE auprès des prévisionnistes professionnels (banques, instituts) : moyenne des réponses.",
  },
  forecastRevised: (edition: string, value: string, change: string) =>
    `Prévision précédente (${edition}) : ${value}, révisée de ${change}`,
  forecastSame: (edition: string) => `Inchangée par rapport à la prévision précédente (${edition})`,
  forecastNew: "Première prévision pour cette année",
  /** PIB : « +1,3 % sur 1 an ». */
  annual: (text: string) => `${text} sur 1 an`,

  // Premier lancement : liste vide pendant le téléchargement, ou sources injoignables.
  firstLoading: "Premier téléchargement des données de la BCE et d'Eurostat, une dizaine de secondes ou plus si la BCE est lente…",
  firstFailed: "Données indisponibles pour l'instant : vérifiez la connexion, Glaux réessaie toutes les 5 minutes (ou ↻).",

  // Écran d'accueil (premier lancement)
  welcomeTitle: "Bienvenue dans Glaux",
  welcomeLead: "La zone euro en un coup d'œil, avec les données officielles de la BCE et d'Eurostat. Sans compte, sans pistage.",
  welcomeWhereMac:
    "Glaux vit dans la barre des menus, en haut à droite de l'écran : un clic sur son icône ouvre ce panneau, un clic ailleurs le ferme.",
  welcomeWhereWindows:
    "Glaux vit dans la zone de notification, en bas à droite. Icône invisible ? Cliquez sur la flèche ^ et glissez-la dans la barre des tâches.",
  welcomeShortcut: (keys: string) => `${keys} ouvre Glaux depuis n'importe quelle app.`,
  welcomeDetail: "Un clic sur un indicateur : sa courbe, de 1 an à tout l'historique, à exporter en image pour LinkedIn.",
  welcomeIcons: "En haut du panneau :",
  welcomeIconCustomize: "indicateurs affichés",
  welcomeIconNote: "note macro du mois",
  welcomeIconExcel: "export Excel",
  welcomeIconDesk: "Conjoncture",
  welcomeIconRefresh: "actualiser",
  welcomeIconLarge: "agrandir",
  welcomeAutostart: "Ouvrir Glaux au démarrage de l'ordinateur",
  welcomeAlerts: "M'alerter quand la BCE change ses taux ou qu'une nouvelle inflation est publiée",
  welcomeStart: "C'est parti",
  welcomeLoading: "Téléchargement des données de la BCE et d'Eurostat…",
  welcomeReady: "Données prêtes.",
  welcomeFailed: "Sources injoignables pour l'instant : Glaux réessaiera tout seul.",
  /** Trimestre : « T3 2026 ». */
  quarter: (q: number, year: number) => `T${q} ${year}`,
  since: (date: string) => `depuis le ${date}`,

  // Vue détail
  back: "‹ Indicateurs",
  backHint: "Retour à la liste (Échap)",
  oneYear: "1 an",
  fiveYears: "5 ans",
  tenYears: "10 ans",
  maxPeriod: "Max",
  maxHint: "Tout l'historique disponible, téléchargé à la première ouverture",
  loadingLong: "Téléchargement de l'historique…",
  longFailed: "Historique long indisponible pour l'instant : réessayer, ou revenir à 5 ans",
  range: (low: string, high: string) => `Min. ${low} · max. ${high}`,
  noHistory: "Pas encore d'historique",
  readout: (date: string, value: string) => `${date} : ${value}`,
  hoverHint: "Survoler la courbe pour lire chaque mois",
  monthlyAverages: "Moyennes mensuelles",

  // Courbe des taux
  curveSlope: "Pente 2-10 ans",
  curveSub: (date: string) => `États notés AAA · ${date}`,
  curveEnds: "3 mois → 30 ans",
  curveEndsHint: "Taux à 3 mois et à 30 ans de la courbe AAA du jour",
  curveAgo: (months: number) => (months >= 24 ? `il y a ${Math.round(months / 12)} ans` : "il y a 1 an"),
  curveHoverHint: "Survoler la courbe pour lire chaque échéance",
  curveReadout: (tenor: string, value: string, ago: string, past: string) => `${tenor} : ${value} (${ago} : ${past})`,
  curveSparkHint: (short: string, long: string) => `Courbe du jour : ${short} à 3 mois, ${long} à 30 ans`,
  exportImage: "Enregistrer",
  exportHint: (keys: string) => `Enregistrer l'image en PNG dans Images › Glaux (${keys})`,
  exporting: "Enregistrement…",
  exported: "Enregistrée",
  exportFailed: "Échec",
  copyImage: "Copier",
  copyHint: (keys: string) => `Copier l'image, à coller directement dans un post (${keys})`,
  copying: "Copie…",
  copied: "Copiée",
  copyFailed: "Échec",
  formatAria: "Format de l'image",
  formatNames: { portrait: "Portrait 4:5", landscape: "Paysage 16:9", story: "Story 9:16", carousel: "Carrousel PDF" },
  formatHint: (size: string, platforms: string) => `Format de l'image : ${size} px, pour ${platforms}`,
  formatPlatforms: { portrait: "LinkedIn et Instagram", landscape: "LinkedIn et X", story: "TikTok, Reels et stories" },
  // Carrousel LinkedIn : un PDF (couverture, indicateurs affichés, sources).
  carouselHint: (pages: number) =>
    `Carrousel LinkedIn : un PDF de ${pages} pages 4:5 (couverture, indicateurs affichés dans l'ordre du panneau, sources), dans Images › Glaux`,
  carouselProgress: (page: number, total: number) => `Page ${page}/${total}…`,
  carouselDone: "PDF enregistré",
  coverKicker: (month: string) => `Point macro · ${month}`,
  coverTitle: ["La zone euro", "en chiffres"],
  coverSubtitle: "Les derniers chiffres officiels de la BCE et d'Eurostat.",
  swipe: "Faites défiler →",
  endTitle: "Sources et méthode",
  endSources: (downloaded: string) =>
    `Données : Banque centrale européenne (data.ecb.europa.eu) et Eurostat (ec.europa.eu/eurostat), API publiques, téléchargées le ${downloaded}.`,
  endUsSources:
    "États-Unis : taux de la Fed publié par la Réserve fédérale de New York (markets.newyorkfed.org), inflation et chômage par le Bureau of Labor Statistics (api.bls.gov, inflation sur 1 an calculée par Glaux sur l'indice CPI-U), taux à 10 ans par la BCE.",
  endComputed:
    "Calculés par Glaux : taux directeur réel = taux de dépôt − inflation ; pente 2-10 ans = taux AAA à 10 ans − taux AAA à 2 ans ; écarts = taux à 10 ans du pays − taux allemand.",
  endMonthly:
    "Par pays : chiffres mensuels (PIB : trimestriels) ; taux à 10 ans en moyenne du mois (statistiques de convergence).",
  endDisclaimer: "Ces chiffres informent ; ils ne constituent pas un conseil en investissement.",
  endTagline: "Tableau de bord macro de la zone euro",
  endLink: "Mac et Windows · github.com/hugogodart/glaux",

  // Note macro mensuelle
  noteAria: "Note macro du mois",
  noteHint: (keys: string) => `Note macro du mois : faits chiffrés, ton analyse, post LinkedIn et PDF (${keys})`,
  noteTitle: "Note macro",
  noteHelp: "Phrases tirées des données de la BCE et d'Eurostat et des calculs de Glaux. Ton analyse ouvre le post et le PDF.",
  noteAnalysisLabel: "Mon analyse",
  notePlaceholder: "Ce que je retiens du mois, en quelques phrases…",
  noteCount: (n: number, limit: number) => `Post : ${n} / ${limit} caractères`,
  noteTooLong: (n: number, limit: number) => `Post : ${n} / ${limit} caractères, trop long pour LinkedIn`,
  noteEmpty: "Pas encore de données : actualiser (↻), puis rouvrir la note.",
  noteCopy: "Copier le texte",
  noteCopyHint: "Copier le texte du post (titre, analyse, chiffres, sources), à coller dans LinkedIn",
  noteCopied: "Texte copié",
  noteFailed: "Échec",
  noteSave: "Enregistrer le PDF",
  noteSaveHint: (keys: string) =>
    `Note en PDF 4:5 (couverture, analyse, 4 rubriques, sources), dans Images › Glaux (${keys})`,
  noteSaved: "PDF enregistré",
  noteCoverTitle: ["Zone euro :", "le point du mois"],
  noteCoverSubtitle: (withAnalysis: boolean): string =>
    withAnalysis
      ? "Les chiffres officiels de la BCE et d'Eurostat, les faits du mois et mon analyse."
      : "Les chiffres officiels de la BCE et d'Eurostat, et les faits du mois.",
  noteContinued: (title: string) => `${title} (suite)`,

  // Alertes
  alertsOn: "Alertes : oui",
  alertsOff: "Alertes : non",
  alertsBlocked: "Alertes : bloquées",
  alertsOnHint:
    "Notifications activées : changement de taux BCE, nouvelle inflation, rappel le jour J. Cliquer pour les couper.",
  alertsOffHint: "Notifications coupées. Cliquer pour les activer.",

  // Agenda
  ecbLabel: "Décision BCE",
  ecbHint: "Réunion de politique monétaire de la BCE : décision publiée à 14 h 15, conférence de presse à 14 h 45.",
  hicpLabel: "Inflation (flash)",
  hicpHint: (month: string) =>
    `Estimation rapide de l'inflation ${deMois(month)} dans la zone euro, publiée par Eurostat.`,
  today: "aujourd'hui",
  tomorrow: "demain",
  inDays: (n: number) => `dans ${n} jours`,
  nextEcb: (date: string) => `Prochaine décision BCE : ${date}`,
  nextHicp: (date: string) => `Prochaine inflation : ${date}`,
  gdpLabel: "PIB (flash)",
  gdpHint: (quarter: string) =>
    `Estimation rapide du PIB de la zone euro au ${quarter}, publiée par Eurostat à 11 h.`,
  nextGdp: (date: string) => `Prochaine estimation du PIB : ${date}`,

  // Image exportée
  effectiveSince: (date: string) => `en vigueur depuis le ${date}`,
  dataOf: (date: string, monthly: boolean) => (monthly ? `donnée ${deMois(date)}` : `donnée du ${date}`),
  dataOfQuarter: (quarter: string) => `donnée du ${quarter}`,
  overYears: (years: number) => (years > 1 ? `Sur ${years} ans` : "Sur 1 an"),
  fullHistory: "Tout l'historique",
  sinceMonth: (date: string) => `depuis ${date}`,
  source: "Source : Banque centrale européenne (BCE)",

  // ---------- Fenêtre « Conjoncture » (src/desk.ts) ----------
  deskHint: (keys: string) => `Ouvrir la fenêtre Conjoncture : actualités, carte d'Europe, simulateur… (${keys})`,
  deskAria: "Ouvrir la fenêtre Conjoncture",
  deskTagline: "Conjoncture",
  deskCopy: "Copier l'image",
  saveImage: "Enregistrer l'image",
  savePdf: "Enregistrer le PDF",
  saveFolder: (keys: string) => `Dans Images › Glaux (${keys})`,
  themes: { prices: "Prix", activity: "Activité", jobs: "Emploi", rates: "Taux, monnaie et crédit" } as Record<string, string>,
  mapEmpty: "Le tableau s'affiche dès que les premières données sont téléchargées.",
  mapFailed: "Le tableau n'a pas pu être chargé. Réessaie avec le bouton ↻.",
  /** `partial` : historique de 10 ans pas encore là pour toutes les lignes. */
  mapLegend: (partial: boolean) => `Par rapport aux ${partial ? "5 à 10" : "10"} dernières années :`,
  mapLegendHint:
    "Place de chaque valeur dans l'historique de l'indicateur, du plus bas au plus haut. Ni bon ni mauvais signe en soi : un chômage en bleu est bas, une inflation en orange est élevée.",
  mapPartial: "Historique de 10 ans en cours de téléchargement : couleurs provisoires.",
  mapMissing: "Historique de 10 ans indisponible pour l'instant sur certaines lignes : comparées à 5 ans.",
  ranks: ["10 % les plus bas", "bas", "habituel", "haut", "10 % les plus hauts"],
  rankText: (percent: number, unit: string, since: string) => `plus haut que ${percent} % des ${unit} depuis ${since}`,
  rankHighest: (since: string) => `au plus haut depuis ${since}`,
  rankLowest: (since: string) => `au plus bas depuis ${since}`,
  rankMonths: "mois",
  rankQuarters: "trimestres",
  rankNone: "trop peu d'historique pour une couleur",
  medianText: (value: string) => `médiane ${value}`,
  notPublished: (period: string) => `${period} : pas encore publié`,
  mapTitle: (name: string) => `Tableau de conjoncture, ${name}`,
  mapSubtitle: "Couleur : place de chaque valeur dans l'historique récent de l'indicateur.",
  mapSource: "Sources : Eurostat, BCE ; calculs Glaux",
  comingUp: "À venir",
  whatsNew: "Quoi de neuf",
  noNews: "Chaque nouvelle publication et chaque révision s'affichera ici, à partir de la prochaine actualisation.",
  revised: "révisé",
  revisedFrom: (value: string) => `avant révision : ${value}`,
  previously: (value: string) => `période précédente : ${value}`,
  rateDecided: (date: string) => `Taux de dépôt au ${date}`,
  newProjections: { ecb: "Projections de la BCE", spf: "Enquête auprès des experts" } as Record<string, string>,
  yieldLabel: "Taux à 10 ans",
  spreadLabel: (country: string) => `Écart avec ${country}`,
  spreadHint: (own: string, other: string) => `Taux d'emprunt à 10 ans : ${own} moins ${other}, moyenne du mois, en points de base.`,
  compareTo: "Comparer à",
  compareHint: "Change la colonne de comparaison, les pointillés, l'écart de taux et le PDF.",
  colLatest: "Dernier",
  colPeriod: "Période",
  colPrevious: "Précédent",
  colReferenceHint: (name: string) => `${name}, à la même période.`,
  colRank: "Rang",
  colRankHint: "Place parmi les pays suivis à la même période : 1 pour la valeur la plus élevée.",
  colHighest: "Plus haut",
  colLowest: "Plus bas",
  rankOf: (rank: number, count: number) => `${rank}/${count}`,
  sheetSource: "Sources : Eurostat, BCE ; calculs Glaux. Ceci n'est pas un conseil en investissement.",
  sheetEmpty: "La fiche s'affiche dès que les premières données sont téléchargées.",
  sheetSubtitle: "Fiche de conjoncture",
  sheetNote: (name: string) => `Pointillés : ${name}. Rang : 1 pour la valeur la plus élevée des pays suivis, à la même période.`,
  inPeriod: (period: string) => (/^T\d/.test(period) ? `au ${period}` : `en ${period}`),
  factInflation: (value: string, when: string) => `Inflation de ${value} sur 1 an ${when}`,
  factGdp: (value: string, when: string) => `PIB : ${value} sur 1 an ${when}`,
  factUnemployment: (value: string, when: string) => `Chômage de ${value} ${when}`,
  factVersus: (value: string, where: string) => `, contre ${value} ${where}`,
  factSame: (where: string) => `, comme ${where}`,
  factRange: (low: string, lowName: string, high: string, highName: string) =>
    ` ; de ${low} (${lowName}) à ${high} (${highName}) parmi les pays suivis`,
  factYield: (value: string, when: string) => `L'État emprunte à ${value} sur 10 ans ${when}`,
  factSpread: (gap: string, above: boolean, country: string) => `, soit ${gap} de ${above ? "plus" : "moins"} que ${country}`,
  factBund: ", la référence de la zone euro",
  factDeposit: (value: string) => `Taux de dépôt de la BCE : ${value}`,
  factDepositNext: (value: string, date: string) => `, puis ${value} à partir du ${date}`,

  // Journal de prévisions (src/desk-journal.ts)
  journalNew: "Nouvelle prévision",
  journalCountry: "Zone",
  journalSeries: "Indicateur",
  journalDecision: "Décision de la BCE du",
  journalValue: "Ma prévision, en %",
  journalKnown: (value: string) => `Dernier chiffre connu : ${value}`,
  journalAverage: "Moyenne du mois.",
  journalReason: "Pourquoi (facultatif)",
  journalReasonPlaceholder: "Ex. : l'énergie recule, les services restent stables…",
  journalRules:
    "Une prévision est datée et ne se modifie plus. Elle se supprime seulement le jour même. Le chiffre retenu est le premier publié, pas ses révisions.",
  journalSave: "Enregistrer la prévision",
  journalSaved: "Prévision enregistrée.",
  journalBadValue: "Écris un nombre, par exemple 3,4.",
  journalStale: "Données de plus d'un jour : actualise avec ↻ avant d'écrire une prévision.",
  journalFailed: (error: string) => `Échec : ${error}`,
  journalEmpty:
    "Écris ta première prévision, par exemple l'inflation du mois prochain. Glaux la comparera au chiffre publié.",
  journalWaiting: (n: number) => (n > 1 ? `${n} prévisions en attente` : `${n} prévision en attente`),
  journalNoScore: "Le bilan commence avec le premier chiffre publié.",
  journalScore: (closer: number, checked: number, ties: number) =>
    `${closer} sur ${checked} plus ${closer > 1 ? "proches" : "proche"} du résultat que le dernier chiffre connu` +
    (ties > 0 ? ` (${ties} à égalité)` : ""),
  journalErrors: (own: string, known: string) =>
    `Erreur moyenne : ${own}, contre ${known} en supposant que rien ne change.`,
  journalFew: "Moins de 10 prévisions vérifiées : trop peu pour conclure.",
  journalColValue: "Prévision",
  journalColKnown: "Connu alors",
  journalColKnownHint: "Dernier chiffre connu le jour de la prévision : c'est le point de comparaison.",
  journalColActual: "Publié",
  journalColActualHint: "Premier chiffre publié. Une révision ne change pas le bilan.",
  journalColGap: "Écart",
  journalColGapHint: "Prévision moins chiffre publié. En gras : plus proche que le dernier chiffre connu.",
  journalColMade: "Écrite le",
  journalCloser: "Plus proche que le dernier chiffre connu",
  journalNotCloser: "Pas plus proche que le dernier chiffre connu",
  journalRemove: "Supprimer (possible aujourd'hui seulement)",
  journalShown: (shown: number, total: number) => `Les ${shown} prévisions les plus récentes, sur ${total}. Le bilan porte sur toutes.`,
  journalSource: "Sources : Eurostat, BCE ; prévisions personnelles, datées. Ceci n'est pas un conseil en investissement.",

  // Règle de Taylor (src/desk-taylor.ts)
  taylorAssumptions: "Hypothèses",
  taylorMeasure: "Inflation utilisée",
  taylorMeasures: { core: "Sous-jacente", hicp: "Totale" },
  taylorInflation: { core: "Inflation sous-jacente", hicp: "Inflation totale" },
  taylorNeutral: "Taux neutre réel",
  taylorNeutralHint:
    "Taux, inflation déduite, qui ne freine ni ne stimule l'économie. Estimations de la BCE fin 2024 : entre −0,5 et 0,5 %.",
  taylorNatural: "Chômage d'équilibre",
  taylorNaturalHint: (value: string, edition: string) =>
    `En dessous, les salaires accélèrent. Commission européenne (${edition}) : ${value}. Le curseur décale toutes les années.`,
  taylorInflationWeight: "Poids de l'écart d'inflation",
  taylorActivityWeight: "Poids de l'activité",
  taylorActivityHint: "0,5 dans la règle de 1993 ; 1 dans l'approche équilibrée.",
  taylorReset: "Valeurs par défaut",
  taylorHeading: "La règle donne",
  taylorSame: (rate: string) => `, soit à peu près le taux de dépôt de la BCE : ${rate}.`,
  taylorGap: (gap: string, above: boolean, rate: string) =>
    `, soit ${gap} de ${above ? "plus" : "moins"} que le taux de dépôt de la BCE : ${rate}.`,
  taylorRange: (low: string, high: string, from: string, to: string) =>
    `Avec un taux neutre réel entre ${low} et ${high}, le résultat va de ${from} à ${to}.`,
  taylorInflationGap: "Écart à la cible de 2 %",
  taylorActivity: "Activité",
  taylorUnemployment: (period: string) => `chômage : ${period}`,
  taylorTotal: "Taux selon la règle",
  taylorVariants: "Selon la version",
  taylorRules: ["Taylor 1993", "Approche équilibrée"],
  taylorChart: "Règle et taux de dépôt, 10 ans",
  taylorDashed: "trait plein : règle ; pointillés : taux de dépôt",
  taylorReadout: (date: string, rule: string, deposit: string) => `${date} : règle ${rule}, dépôt ${deposit}`,
  taylorLimits:
    "Un repère, pas une prévision. La BCE ne suit pas cette règle : elle regarde surtout l'inflation à venir. Le taux neutre et le chômage d'équilibre s'estiment, ils ne s'observent pas. La courbe garde le même taux neutre pendant 10 ans : c'est une simplification.",
  taylorImageTitle: "Règle de Taylor, zone euro",
  taylorImageRule: (measure: string, neutral: string, natural: string, inflation: string, activity: string) =>
    `Hypothèses : ${measure}, taux neutre réel ${neutral}, chômage d'équilibre ${natural}, poids ${inflation} (inflation) et ${activity} (activité). Écart d'activité : 2 × écart de chômage.`,
  taylorSource:
    "Sources : Eurostat, BCE, Commission européenne (AMECO) ; calculs Glaux. Ni une prévision, ni un conseil en investissement.",
};

type Strings = typeof fr;

const en: Strings = {
  tagline: "Euro area",
  refresh: "Refresh",
  refreshHint: (keys) => `Refresh (${keys})`,
  excelAria: "Export to Excel",
  excelHint: "Export all data to an Excel file (Documents › Glaux)",
  excelDone: "Excel file saved",
  excelFailed: "Excel export failed",
  customizeAria: "Choose indicators",
  enlargePanel: "Enlarge the panel",
  shrinkPanel: "Shrink the panel",
  customizeHint: (keys) => `Choose and reorder indicators (${keys})`,
  quit: "Quit",
  quitHint: (keys) => `Quit Glaux (${keys})`,
  loading: "Loading…",
  brandHint: (version) => `Glaux ${version} · ECB and Eurostat data`,
  agendaAria: "Calendar",
  indicatorsAria: "Macroeconomic indicators",
  periodAria: "Period",
  switchLanguage: "Français",
  switchLanguageHint: "Passer Glaux en français",

  refreshing: "Refreshing…",
  offlineSince: (time) => `Refresh pending · data from ${time}`,
  partialData: "Partial data · retrying automatically",
  unreachable: "Sources unreachable · retry in 5 min",
  updated: (time, today) => `Updated ${today ? "at" : "on"} ${time}`,
  loadingData: "Loading data…",

  installUpdate: (version) => `Install v${version}`,
  installUpdateHint: (version) => `New Glaux version (${version}): click to install it and restart the app.`,
  updating: "Updating…",
  updateFailed: (error) => `Update failed (${error}). Click to try again.`,

  derivedSection: "Computed by Glaux",
  usSection: "United States",
  usHint: "Compared with the euro area: open an indicator, the euro area is dashed.",
  usName: "United States",
  usTagline: "United States",
  dashedOf: (name) => `dashed: ${name}`,
  euroSection: "Euro area",
  euroHint: "Indicators for the euro area as a whole (ECB rates, markets, money and credit).",
  countrySection: "Euro area or by country",
  countryHint: "Open an indicator to choose the euro area or a country.",
  countriesSwitch: "Euro area or country shown in this row",
  countryReadout: (value, euroName, euroValue) => `${value} · ${euroName} ${euroValue}`,
  euroDashed: "dashed: euro area",
  derivedHint: "Indicators computed from ECB and Eurostat series.",
  sparkHint: (low, high) => `Past year: low ${low}, high ${high}`,
  groupSub: (unit, date) => `in ${unit} · ${date}`,
  memberHint: (label, value, change) => `${label}: ${value} (${change})`,

  customizeTitle: "Displayed indicators",
  customizeHelp: "Click a row to show or hide it, drag it to change the order.",
  resetLayout: "Reset",
  resetLayoutHint: "Back to the original list: every indicator, in the original order",
  keepOne: "At least one indicator stays visible",
  moveHint: "Drag to move (or ↑ ↓ on the keyboard)",
  countriesAria: "Countries shown in this row",
  countriesFull: "3 countries at most: remove one first",
  countriesOne: "At least one country stays visible",

  percent: (n) => `${n}%`,
  basisPoints: (n) => `${n} bp`,
  bpUnit: "bp",
  points: (n) => `${n} pp`,
  change: (text) => `${text} over 1 month`,
  stable: "unchanged over 1 month",
  changeQuarter: (text) => `${text} over 1 quarter`,
  stableQuarter: "unchanged over 1 quarter",
  announced: (rate, date) => `→ ${rate} on ${date}`,
  announcedLong: (rate, date) => `in force, then ${rate} from ${date}`,
  announcedHint: (rate, decided, effective) =>
    `Decided by the ECB on ${decided}: the deposit rate moves to ${rate} on ${effective}.`,
  forecastTitle: "Forecasts (annual average)",
  forecastSource: { ecb: "ECB", spf: "Experts" },
  forecastSourceHint: {
    ecb: "Eurosystem and ECB staff projections, published four times a year with the rate decision.",
    spf: "Quarterly ECB Survey of Professional Forecasters (banks, institutes): average of replies.",
  },
  forecastRevised: (edition, value, change) => `Previous forecast (${edition}): ${value}, revised by ${change}`,
  forecastSame: (edition) => `Unchanged from the previous forecast (${edition})`,
  forecastNew: "First forecast for this year",
  annual: (text) => `${text} year on year`,

  firstLoading: "First download of ECB and Eurostat data, about ten seconds, or more if the ECB is slow…",
  firstFailed: "Data unavailable for now: check your connection; Glaux retries every 5 minutes (or ↻).",

  welcomeTitle: "Welcome to Glaux",
  welcomeLead: "The euro area at a glance, with official ECB and Eurostat data. No account, no tracking.",
  welcomeWhereMac:
    "Glaux lives in the menu bar, at the top right of the screen: click its icon to open this panel, click anywhere else to close it.",
  welcomeWhereWindows:
    "Glaux lives in the notification area, at the bottom right. Can't see the icon? Click the ^ arrow and drag it onto the taskbar.",
  welcomeShortcut: (keys) => `${keys} opens Glaux from any app.`,
  welcomeDetail: "Click an indicator for its chart, from 1 year to its full history, ready to export as an image for LinkedIn.",
  welcomeIcons: "At the top of the panel:",
  welcomeIconCustomize: "displayed indicators",
  welcomeIconNote: "monthly macro note",
  welcomeIconExcel: "Excel export",
  welcomeIconDesk: "Macro monitor",
  welcomeIconRefresh: "refresh",
  welcomeIconLarge: "enlarge",
  welcomeAutostart: "Open Glaux when the computer starts",
  welcomeAlerts: "Alert me when the ECB changes rates or a new inflation figure comes out",
  welcomeStart: "Get started",
  welcomeLoading: "Downloading ECB and Eurostat data…",
  welcomeReady: "Data ready.",
  welcomeFailed: "Sources unreachable for now: Glaux will retry on its own.",
  quarter: (q, year) => `Q${q} ${year}`,
  since: (date) => `since ${date}`,

  back: "‹ Indicators",
  backHint: "Back to the list (Esc)",
  oneYear: "1 year",
  fiveYears: "5 years",
  tenYears: "10 years",
  maxPeriod: "Max",
  maxHint: "Full available history, downloaded the first time you open it",
  loadingLong: "Downloading history…",
  longFailed: "Long history unavailable for now: try again, or go back to 5 years",
  range: (low, high) => `Low ${low} · high ${high}`,
  noHistory: "No history yet",
  readout: (date, value) => `${date}: ${value}`,
  hoverHint: "Hover over the chart to read each month",
  monthlyAverages: "Monthly averages",

  curveSlope: "2-10Y slope",
  curveSub: (date) => `AAA-rated governments · ${date}`,
  curveEnds: "3M → 30Y",
  curveEndsHint: "3-month and 30-year rates of today's AAA curve",
  curveAgo: (months) => (months >= 24 ? `${Math.round(months / 12)} years ago` : "1 year ago"),
  curveHoverHint: "Hover over the chart to read each maturity",
  curveReadout: (tenor, value, ago, past) => `${tenor}: ${value} (${ago}: ${past})`,
  curveSparkHint: (short, long) => `Today's curve: ${short} at 3 months, ${long} at 30 years`,
  exportImage: "Save",
  exportHint: (keys) => `Save the image as PNG in Pictures › Glaux (${keys})`,
  exporting: "Saving…",
  exported: "Saved",
  exportFailed: "Failed",
  copyImage: "Copy",
  copyHint: (keys) => `Copy the image to paste it straight into a post (${keys})`,
  copying: "Copying…",
  copied: "Copied",
  copyFailed: "Failed",
  formatAria: "Image format",
  formatNames: { portrait: "Portrait 4:5", landscape: "Landscape 16:9", story: "Story 9:16", carousel: "PDF carousel" },
  formatHint: (size, platforms) => `Image format: ${size} px, for ${platforms}`,
  formatPlatforms: { portrait: "LinkedIn and Instagram", landscape: "LinkedIn and X", story: "TikTok, Reels and stories" },
  carouselHint: (pages) =>
    `LinkedIn carousel: a ${pages}-page 4:5 PDF (cover, indicators shown in panel order, sources), in Pictures › Glaux`,
  carouselProgress: (page, total) => `Page ${page}/${total}…`,
  carouselDone: "PDF saved",
  coverKicker: (month) => `Macro update · ${month}`,
  coverTitle: ["The euro area", "in numbers"],
  coverSubtitle: "The latest official figures from the ECB and Eurostat.",
  swipe: "Swipe →",
  endTitle: "Sources and method",
  endSources: (downloaded) =>
    `Data: European Central Bank (data.ecb.europa.eu) and Eurostat (ec.europa.eu/eurostat), public APIs, downloaded on ${downloaded}.`,
  endUsSources:
    "United States: Fed rate from the Federal Reserve Bank of New York (markets.newyorkfed.org), inflation and unemployment from the Bureau of Labor Statistics (api.bls.gov, year-on-year inflation computed by Glaux from the CPI-U index), 10-year yield from the ECB.",
  endComputed:
    "Computed by Glaux: real policy rate = deposit rate − inflation; 2-10Y slope = AAA 10-year yield − AAA 2-year yield; spreads = country 10-year yield − German yield.",
  endMonthly:
    "By country: monthly figures (GDP: quarterly); 10-year yields as monthly averages (convergence statistics).",
  endDisclaimer: "These figures are for information only; they are not investment advice.",
  endTagline: "Euro area macro dashboard",
  endLink: "Mac and Windows · github.com/hugogodart/glaux",

  noteAria: "Monthly macro note",
  noteHint: (keys) => `Monthly macro note: key facts, your analysis, LinkedIn post and PDF (${keys})`,
  noteTitle: "Macro note",
  noteHelp: "Sentences built from ECB and Eurostat data and Glaux calculations. Your analysis opens the post and the PDF.",
  noteAnalysisLabel: "My analysis",
  notePlaceholder: "What I take away from this month, in a few sentences…",
  noteCount: (n, limit) => `Post: ${n} / ${limit} characters`,
  noteTooLong: (n, limit) => `Post: ${n} / ${limit} characters, too long for LinkedIn`,
  noteEmpty: "No data yet: refresh (↻), then reopen the note.",
  noteCopy: "Copy text",
  noteCopyHint: "Copy the post text (title, analysis, figures, sources), ready to paste into LinkedIn",
  noteCopied: "Text copied",
  noteFailed: "Failed",
  noteSave: "Save PDF",
  noteSaveHint: (keys) => `4:5 PDF note (cover, analysis, 4 sections, sources), in Pictures › Glaux (${keys})`,
  noteSaved: "PDF saved",
  noteCoverTitle: ["Euro area:", "the month in review"],
  noteCoverSubtitle: (withAnalysis) =>
    withAnalysis
      ? "Official ECB and Eurostat figures, the month's key facts and my analysis."
      : "Official ECB and Eurostat figures, and the month's key facts.",
  noteContinued: (title) => `${title} (continued)`,

  alertsOn: "Alerts: on",
  alertsOff: "Alerts: off",
  alertsBlocked: "Alerts: blocked",
  alertsOnHint:
    "Notifications on: ECB rate changes, new inflation figures, same-day reminders. Click to turn them off.",
  alertsOffHint: "Notifications off. Click to turn them on.",

  ecbLabel: "ECB decision",
  ecbHint: "ECB monetary policy meeting: decision published at 14:15 CET, press conference at 14:45.",
  hicpLabel: "Flash inflation",
  hicpHint: (month) => `Eurostat's flash estimate of euro area inflation for ${month}.`,
  today: "today",
  tomorrow: "tomorrow",
  inDays: (n) => `in ${n} days`,
  nextEcb: (date) => `Next ECB decision: ${date}`,
  nextHicp: (date) => `Next inflation release: ${date}`,
  gdpLabel: "Flash GDP",
  gdpHint: (quarter) => `Eurostat's preliminary flash estimate of euro area GDP for ${quarter}, out at 11:00 CET.`,
  nextGdp: (date) => `Next GDP flash: ${date}`,

  effectiveSince: (date) => `effective since ${date}`,
  dataOf: (date) => `data for ${date}`,
  dataOfQuarter: (quarter) => `data for ${quarter}`,
  overYears: (years) => (years > 1 ? `Over ${years} years` : "Over 1 year"),
  fullHistory: "Full history",
  sinceMonth: (date) => `since ${date}`,
  source: "Source: European Central Bank (ECB)",

  deskHint: (keys) => `Open the Macro monitor window: news, map of Europe, simulator… (${keys})`,
  deskAria: "Open the Macro monitor window",
  deskTagline: "Macro monitor",
  deskCopy: "Copy image",
  saveImage: "Save image",
  savePdf: "Save PDF",
  saveFolder: (keys) => `In Pictures › Glaux (${keys})`,
  themes: { prices: "Prices", activity: "Activity", jobs: "Jobs", rates: "Rates, money and credit" },
  mapEmpty: "The heatmap appears as soon as the first data is downloaded.",
  mapFailed: "The heatmap could not be loaded. Try again with the ↻ button.",
  mapLegend: (partial) => `Compared with the last ${partial ? "5 to 10" : "10"} years:`,
  mapLegendHint:
    "Where each value stands in the indicator's own history, from lowest to highest. Neither good nor bad in itself: blue unemployment is low, orange inflation is high.",
  mapPartial: "Downloading 10 years of history: colours are provisional.",
  mapMissing: "10 years of history not available yet for some rows: compared with 5 years.",
  ranks: ["lowest 10%", "low", "usual", "high", "highest 10%"],
  rankText: (percent, unit, since) => `higher than ${percent}% of ${unit} since ${since}`,
  rankHighest: (since) => `the highest since ${since}`,
  rankLowest: (since) => `the lowest since ${since}`,
  rankMonths: "months",
  rankQuarters: "quarters",
  rankNone: "not enough history for a colour",
  medianText: (value) => `median ${value}`,
  notPublished: (period) => `${period}: not published yet`,
  mapTitle: (name) => `Macro heatmap, ${name}`,
  mapSubtitle: "Colour: where each value stands in the indicator's own recent history.",
  mapSource: "Sources: Eurostat, ECB; Glaux calculations",
  comingUp: "Coming up",
  whatsNew: "What's new",
  noNews: "Every new release and revision will show up here, starting with the next refresh.",
  revised: "revised",
  revisedFrom: (value) => `before revision: ${value}`,
  previously: (value) => `previous period: ${value}`,
  rateDecided: (date) => `Deposit rate from ${date}`,
  newProjections: { ecb: "ECB projections", spf: "Survey of forecasters" },
  yieldLabel: "10-year yield",
  spreadLabel: (country) => `Spread vs ${country}`,
  spreadHint: (own, other) => `10-year borrowing rate: ${own} minus ${other}, monthly average, in basis points.`,
  compareTo: "Compare with",
  compareHint: "Changes the comparison column, the dashed lines, the yield spread and the PDF.",
  colLatest: "Latest",
  colPeriod: "Period",
  colPrevious: "Previous",
  colReferenceHint: (name) => `${name}, for the same period.`,
  colRank: "Rank",
  colRankHint: "Position among the countries covered for the same period: 1 is the highest value.",
  colHighest: "Highest",
  colLowest: "Lowest",
  rankOf: (rank, count) => `${rank}/${count}`,
  sheetSource: "Sources: Eurostat, ECB; Glaux calculations. This is not investment advice.",
  sheetEmpty: "The sheet appears as soon as the first data is downloaded.",
  sheetSubtitle: "Macro sheet",
  sheetNote: (name) => `Dashed: ${name}. Rank: 1 is the highest value among the countries covered, for the same period.`,
  inPeriod: (period) => `in ${period}`,
  factInflation: (value, when) => `Inflation at ${value} y/y ${when}`,
  factGdp: (value, when) => `GDP: ${value} y/y ${when}`,
  factUnemployment: (value, when) => `Unemployment at ${value} ${when}`,
  factVersus: (value, where) => `, against ${value} ${where}`,
  factSame: (where) => `, the same as ${where}`,
  factRange: (low, lowName, high, highName) =>
    `; from ${low} (${lowName}) to ${high} (${highName}) among the countries covered`,
  factYield: (value, when) => `The government borrows at ${value} over 10 years ${when}`,
  factSpread: (gap, above, country) => `, ${gap} ${above ? "above" : "below"} ${country}`,
  factBund: ", the euro area benchmark",
  factDeposit: (value) => `ECB deposit rate: ${value}`,
  factDepositNext: (value, date) => `, then ${value} from ${date}`,

  journalNew: "New forecast",
  journalCountry: "Area",
  journalSeries: "Indicator",
  journalDecision: "ECB decision on",
  journalValue: "My forecast, in %",
  journalKnown: (value) => `Latest known figure: ${value}`,
  journalAverage: "Monthly average.",
  journalReason: "Why (optional)",
  journalReasonPlaceholder: "E.g. energy is falling, services are steady…",
  journalRules:
    "A forecast is dated and cannot be edited. It can only be deleted the same day. The outcome is the first figure published, not later revisions.",
  journalSave: "Save forecast",
  journalSaved: "Forecast saved.",
  journalBadValue: "Enter a number, for example 3.4.",
  journalStale: "Data is over a day old: refresh with ↻ before writing a forecast.",
  journalFailed: (error) => `Failed: ${error}`,
  journalEmpty: "Write your first forecast, for example next month's inflation. Glaux will compare it with the published figure.",
  journalWaiting: (n) => (n === 1 ? "1 forecast pending" : `${n} forecasts pending`),
  journalNoScore: "The track record starts with the first published figure.",
  journalScore: (closer, checked, ties) =>
    `${closer} of ${checked} closer to the outcome than the latest known figure` + (ties > 0 ? ` (${ties} tied)` : ""),
  journalErrors: (own, known) => `Average error: ${own}, against ${known} when assuming no change.`,
  journalFew: "Fewer than 10 forecasts checked: too few to conclude.",
  journalColValue: "Forecast",
  journalColKnown: "Known then",
  journalColKnownHint: "Latest figure known on the day of the forecast: the benchmark.",
  journalColActual: "Published",
  journalColActualHint: "First published figure. Revisions do not change the track record.",
  journalColGap: "Gap",
  journalColGapHint: "Forecast minus published figure. Bold: closer than the latest known figure.",
  journalColMade: "Written on",
  journalCloser: "Closer than the latest known figure",
  journalNotCloser: "Not closer than the latest known figure",
  journalRemove: "Delete (today only)",
  journalShown: (shown, total) => `The ${shown} most recent forecasts out of ${total}. The track record covers all of them.`,
  journalSource: "Sources: Eurostat, ECB; personal forecasts, dated. This is not investment advice.",

  taylorAssumptions: "Assumptions",
  taylorMeasure: "Inflation measure",
  taylorMeasures: { core: "Core", hicp: "Headline" },
  taylorInflation: { core: "Core inflation", hicp: "Headline inflation" },
  taylorNeutral: "Real neutral rate",
  taylorNeutralHint:
    "Rate, net of inflation, that neither slows nor boosts the economy. ECB estimates at end-2024: between −0.5 and 0.5%.",
  taylorNatural: "Equilibrium unemployment",
  taylorNaturalHint: (value, edition) =>
    `Below it, wages speed up. European Commission (${edition}): ${value}. The slider shifts every year.`,
  taylorInflationWeight: "Weight on the inflation gap",
  taylorActivityWeight: "Weight on activity",
  taylorActivityHint: "0.5 in the 1993 rule; 1 in the balanced approach.",
  taylorReset: "Default values",
  taylorHeading: "The rule gives",
  taylorSame: (rate) => `, about the same as the ECB deposit rate: ${rate}.`,
  taylorGap: (gap, above, rate) => `, ${gap} ${above ? "above" : "below"} the ECB deposit rate: ${rate}.`,
  taylorRange: (low, high, from, to) =>
    `With a real neutral rate between ${low} and ${high}, the result ranges from ${from} to ${to}.`,
  taylorInflationGap: "Gap to the 2% target",
  taylorActivity: "Activity",
  taylorUnemployment: (period) => `unemployment: ${period}`,
  taylorTotal: "Rate according to the rule",
  taylorVariants: "By version",
  taylorRules: ["Taylor 1993", "Balanced approach"],
  taylorChart: "Rule and deposit rate, 10 years",
  taylorDashed: "solid: rule; dashed: deposit rate",
  taylorReadout: (date, rule, deposit) => `${date}: rule ${rule}, deposit ${deposit}`,
  taylorLimits:
    "A benchmark, not a forecast. The ECB does not follow this rule: it mostly looks at future inflation. The neutral rate and equilibrium unemployment are estimated, not observed. The chart keeps the same neutral rate for 10 years, which is a simplification.",
  taylorImageTitle: "Taylor rule, euro area",
  taylorImageRule: (measure, neutral, natural, inflation, activity) =>
    `Assumptions: ${measure}, real neutral rate ${neutral}, equilibrium unemployment ${natural}, weights ${inflation} (inflation) and ${activity} (activity). Activity gap: 2 × unemployment gap.`,
  taylorSource:
    "Sources: Eurostat, ECB, European Commission (AMECO); Glaux calculations. Neither a forecast nor investment advice.",
};

/** Textes dans la langue actuelle. */
export function t(): Strings {
  return current === "fr" ? fr : en;
}
