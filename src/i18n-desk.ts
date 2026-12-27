// Textes des écrans de la fenêtre ajoutés en v2.0 (les autres sont dans i18n.ts).

import { lang } from "./i18n";

const fr = {
  screens: {
    today: "Aujourd'hui",
    time: "Remonter le temps",
    press: "Actualités",
    calendar: "Calendrier et surprises",
    banks: "Banques centrales",
    europe: "Carte d'Europe",
    simulator: "Simulateur d'inflation",
    map: "Zone euro et pays",
    sheet: "Zone euro et pays",
    taylor: "Règle de Taylor",
    debt: "Dette publique",
    journal: "Mes prévisions",
    sources: "Sources et contrôles",
  } as Record<string, string>,
  menu: "Écrans",
  helpTitle: "Comprendre",
  helpPlaceholder: "Un mot, une question…",
  helpClose: "Fermer",
  helpHere: (screen: string) => `Sur cet écran : ${screen}`,
  helpAll: "Autres sujets",
  helpFound: (count: number): string => (count > 1 ? "Réponses" : "Réponse"),
  helpNothing: "Rien d'écrit là-dessus. Essaie un mot plus simple, comme « inflation », « dette » ou « Taylor ». Le détail des calculs est sur la page Méthodologie du site.",
  helpNow: "En ce moment, zone euro.",
  helpFigure: (name: string, value: string, date: string, share: number) =>
    `${name.replace(", zone euro", "")} : ${value} (${date}). ${
      share >= 100 ? "Au plus haut depuis 10 ans." : share <= 0 ? "Au plus bas depuis 10 ans." : `Plus haut que ${share}\u00a0% des chiffres des 10 dernières années.`
    }`,
  helpOpen: (screen: string) => `Ouvrir : ${screen}`,
  groups: { follow: "Suivre", compare: "Comparer", simulate: "Simuler" } as Record<string, string>,
  countryViews: { map: "13 mois de chiffres", sheet: "Fiche et courbes" } as Record<string, string>,
  mapHeadline: (name: string, high: number, low: number, total: number) =>
    high + low === 0
      ? `${name} : aucun des ${total} indicateurs à un niveau extrême.`
      : `${name} : sur ${total} indicateurs, ${high === 0 ? "aucun très haut" : `${high} très haut${high > 1 ? "s" : ""}`} et ${low === 0 ? "aucun très bas" : `${low} très bas`}.`,
  mapHeadlineSub: (high: string[], low: string[]) =>
    [high.length ? `Très haut : ${high.join(", ")}.` : "", low.length ? `Très bas : ${low.join(", ")}.` : ""].filter(Boolean).join(" "),
  sheetHeadline: (name: string, inflation: string, growth: string, unemployment: string) =>
    `${name} : ${inflation} d'inflation, ${growth} de croissance, ${unemployment} de chômage.`,
  appearance: "Apparence",
  dark: "Sombre",
  light: "Clair",
  loading: "Chargement…",
  unavailable: "Données indisponibles pour l'instant. Vérifie ta connexion, puis réessaie avec le bouton ↻.",

  // Aujourd'hui
  headlineInflation: (value: string, change: number) =>
    `L'inflation ${change < 0 ? "reflue à" : change > 0 ? "remonte à" : "reste à"} ${value}.`,
  headlineUnusual: (name: string, highest: boolean, year: string) =>
    ` ${name} au plus ${highest ? "haut" : "bas"} depuis ${year}.`,
  headlineEnergy: (share: string) => ` L'énergie en explique ${share}.`,
  todaySub: (date: string) => `Zone euro, chiffres disponibles le ${date}`,
  names: {
    gdp_yoy: "PIB sur 1 an",
    industry: "Production industrielle, sur 1 an",
    loans_nfc: "Crédit aux entreprises, sur 1 an",
    yield_10y: "Taux à 10 ans, zone euro",
    spread_fr: "Écart France-Allemagne à 10 ans",
    deposit_rate: "Taux de dépôt de la BCE",
    unemployment: "Chômage",
    esi: "Climat économique",
  } as Record<string, string>,
  colLatest: "Dernier",
  colBefore: "Avant",
  colFiveYears: "5 ans",
  colPlace: "Place sur 10 ans",
  colEcb: (year: number) => `BCE, ${year}`,
  ecbHint: (year: number) => `Prévision de la BCE, moyenne de ${year}.`,
  placeHint: (percent: number, low: string, high: string, since: string) =>
    `Plus haut que ${percent} % des valeurs depuis ${since}. De ${low} à ${high}.`,
  placeKey:
    "Place sur 10 ans : le trait est le dernier chiffre, la bande grise la moitié centrale. En orange, les 10 % les plus hauts ; en bleu, les 10 % les plus bas.",
  moreRows: (count: number) => `Voir les ${count} indicateurs`,
  fewerRows: "Voir l'essentiel",
  todaySource: "Sources : BCE, Eurostat ; calculs Glaux",
  breakdown: "D'où vient l'inflation",
  parts: ["Énergie", "Services", "Alimentation", "Biens"],
  headline: "Inflation totale",
  breakdownReadout: (month: string, total: string, energy: string, services: string) =>
    `${month} : ${total}, dont énergie ${energy}, services ${services}`,
  unusual: "Ce qui sort de l'ordinaire",
  unusualText: (value: string, highest: boolean, since: string) => `${value}, au plus ${highest ? "haut" : "bas"} depuis ${since}`,
  unusualRecord: (value: string, highest: boolean, from: string) =>
    `${value}, au plus ${highest ? "haut" : "bas"} depuis le début de la série (${from})`,
  unusualNone: "Aucun chiffre au plus haut ou au plus bas depuis 2 ans ou plus.",
  unusualChance: (extreme: number, compared: number, chance: number) =>
    `${extreme} séries sur ${compared} sont dans leurs 5 % les plus hauts ou les plus bas sur 10 ans. Le hasard en donnerait environ ${chance}${
      extreme > chance * 1.5 ? " : le mois est vraiment inhabituel." : " : dans l'ensemble, un mois normal."
    }`,
  spreadName: (country: string) => `Écart de taux ${country}-\u2060Allemagne`,
  comingUp: "À venir",
  expected: (value: string) => `${value} attendu par la BCE`,
  lastKnown: (value: string) => `dernier : ${value}`,
  depositNow: (value: string) => `Taux de dépôt : ${value}`,
  allSurprises: "Voir le calendrier et les surprises",
  allPress: "Voir toutes les actualités",
  open: "Ouvrir dans le navigateur",

  // Actualités
  pressTitle: "Actualités économiques",
  pressSub: "Publiées par la BCE, Eurostat, l'Insee et la Fed, dans leur langue. Un clic ouvre la page d'origine.",
  sources: { ecb: "BCE", eurostat: "Eurostat", insee: "Insee", fed: "Fed" } as Record<string, string>,
  topics: {
    policy: "Politique monétaire",
    prices: "Prix",
    activity: "Activité",
    jobs: "Emploi",
    finance: "Dette et crédit",
    other: "Autre",
  } as Record<string, string>,
  all: "Tout",
  pressSource: "Source",
  pressTopic: "Thème",
  pressNone: "Aucune actualité pour ce choix ces 60 derniers jours.",
  pressAt: (time: string) => `Relevé à ${time}`,
  today: "Aujourd'hui",
  yesterday: "Hier",

  // Calendrier et surprises
  calendarTitle: (month: string, actual: string, expected: string, gap: number) =>
    Math.abs(gap) < 0.15
      ? `L'inflation ${month} est sortie comme la BCE l'attendait : ${actual}.`
      : `L'inflation ${month} est sortie ${gap > 0 ? "au-dessus" : "au-dessous"} de ce que la BCE attendait : ${actual} au lieu de ${expected}.`,
  calendarFallback: "Prochaines publications",
  calendarSub: "Ce que la BCE attend avant chaque publication, et la surprise une fois le chiffre sorti. Clique une publication pour ouvrir sa fiche.",
  indicators: { hicp: "Inflation", core_inflation: "Inflation sous-jacente", gdp_qoq: "PIB sur 1 trimestre" } as Record<string, string>,
  ecbDecision: "Décision de la BCE",
  colDate: "Date",
  colRelease: "Publication",
  colExpected: "Attendu par la BCE",
  colPrevious: "Dernier chiffre",
  justOut: "Sorti récemment",
  surprises: "Attendu et publié, 12 derniers mois",
  surpriseKey: { expected: "Attendu par la BCE", actual: "Publié" },
  surpriseReadout: (period: string, expected: string, actual: string, gap: string) =>
    `${period} : ${expected} attendu, ${actual} publié (${gap})`,
  surpriseScore: (error: string, above: number, below: number, count: number) =>
    `Écart moyen : ${error} point. Plus haut que prévu ${above} fois sur ${count}, plus bas ${below} fois.`,
  methodTitle: "Comment l'attendu est calculé",
  method:
    "La BCE prévoit une moyenne par trimestre. L'attendu d'un mois est ce qu'il faut pour la tenir, une fois retirés les mois déjà publiés, avec la dernière édition des projections parue avant le chiffre. Ce calcul est celui de Glaux ; un écart de 0,1 point peut venir des arrondis.",
  edition: (date: string) => `Dernière édition : ${date}`,

  // Règle de Taylor (les autres textes sont dans i18n.ts)
  taylorTitle: (rule: string, rate: string, same: boolean) =>
    same ? `La règle de Taylor donne ${rule}, à peu près comme la BCE (${rate}).` : `La règle de Taylor donne ${rule}. La BCE est à ${rate}.`,

  // Dette publique
  euroArea: "Zone euro",
  debtRising: (name: string, level: string, value: number, gap: string) =>
    `${name} : la dette atteint ${level} du PIB. Il manque ${gap} ${value < 2 ? "point" : "points"} de PIB par an pour la stabiliser.`,
  debtFalling: (name: string, level: string, value: number, gap: string) =>
    `${name} : la dette est à ${level} du PIB. Le solde primaire dépasse de ${gap} ${value < 2 ? "point" : "points"} ce qu'il faut pour la stabiliser.`,
  debtStable: (name: string, level: string) => `${name} : la dette est à ${level} du PIB, à peu près stable au rythme actuel.`,
  debtSub: (rate: string, growth: string, gap: number) =>
    gap > 0.05
      ? `Le taux payé sur la dette (${rate}) dépasse la croissance en valeur (${growth}). Même avec un budget équilibré hors intérêts, la dette monterait.`
      : gap < -0.05
        ? `La croissance en valeur (${growth}) dépasse le taux payé sur la dette (${rate}), ce qui allège la dette.`
        : `Le taux payé sur la dette et la croissance en valeur sont au même niveau (${rate}).`,
  debtHead: [
    ["Pays", ""],
    ["Dette", "Dette publique, en % du PIB"],
    ["Sur 1 an", "Variation de la dette, en points de PIB"],
    ["Solde", "Solde public des 4 derniers trimestres, en % du PIB"],
    ["Taux payé", "Intérêts des 4 derniers trimestres, rapportés à la dette un an plus tôt"],
    ["Croissance", "Croissance du PIB en valeur, inflation comprise, sur 4 trimestres"],
    ["Primaire", "Solde primaire : solde public sans les intérêts, en % du PIB"],
    ["Manque", "Points de PIB qui manquent au solde primaire pour stabiliser la dette ; négatif : la dette baisse"],
  ] as [string, string][],
  debtNote: (period: string) => `Chiffres au ${period}. Clique sur un pays pour voir ses courbes.`,
  debtRates: (name: string) => `Taux payé et croissance, ${name}`,
  rateKey: "Taux payé sur la dette",
  growthKey: "Croissance en valeur",
  debtPath: (name: string) => `Dette dans 10 ans, ${name}`,
  projected: "projection",
  debtLevers: { growth: "Croissance", market: "Taux d'emprunt", primary: "Solde primaire" } as Record<string, string>,
  debtGrowthHint: (now: string, average: string) => `Inflation comprise. 4 derniers trimestres : ${now} ; moyenne sur 10 ans : ${average}`,
  debtMarketHint: (rate: string, month: string, years: string) =>
    `Taux des nouveaux emprunts à plus d'un an. Moyenne sur 12 mois en ${month} : ${rate}. Durée moyenne de la dette : ${years} ans`,
  debtPrimaryHint: (now: string) => `Solde public sans les intérêts, atteint en 5 ans. Aujourd'hui : ${now}`,
  debtPresets: { recent: "Comme les 12 derniers mois", average: "Croissance moyenne sur 10 ans", shock: "Taux + 2 points", stable: "Stabiliser la dette" } as Record<string, string>,
  debtThen: (year: number, now: string) => `du PIB : la dette en ${year}, contre ${now} aujourd'hui`,
  interestThen: (year: number, now: string) => `du PIB : les intérêts en ${year}, contre ${now} aujourd'hui`,
  stableThen: (now: string) => `% du PIB : le solde primaire qui stabiliserait la dette, contre ${now} aujourd'hui`,
  debtLimits:
    "Un calcul, pas une prévision : trois réglages, tenus pendant 10 ans. Un effort budgétaire freinerait aussi la croissance, ce qui n'est pas compté.",
  debtSource: "Sources : Eurostat, BCE ; calculs Glaux",

  // Banques centrales
  banks: {
    XM: "BCE", US: "Fed (États-Unis)", GB: "Royaume-Uni", JP: "Japon", CH: "Suisse", CA: "Canada", AU: "Australie",
    SE: "Suède", NO: "Norvège", DK: "Danemark", PL: "Pologne", CZ: "Tchéquie", HU: "Hongrie", CN: "Chine", IN: "Inde",
    BR: "Brésil",
  } as Record<string, string>,
  bankRates: {
    XM: "Taux de dépôt",
    US: "Taux des fonds fédéraux, borne haute",
    GB: "Taux de la Banque d'Angleterre",
    JP: "Taux au jour le jour visé par la Banque du Japon",
    CH: "Taux directeur de la BNS",
    CA: "Taux cible de la Banque du Canada",
    AU: "Taux cible de la Banque d'Australie",
    SE: "Taux directeur de la Riksbank",
    NO: "Taux directeur de la Norges Bank",
    DK: "Certificats de dépôt de la Banque du Danemark",
    PL: "Taux de référence de la Banque de Pologne",
    CZ: "Taux repo à 2 semaines",
    HU: "Taux de base de la Banque de Hongrie",
    CN: "Taux préférentiel des prêts à 1 an",
    IN: "Taux repo de la Banque de réserve de l'Inde",
    BR: "Taux Selic visé",
  } as Record<string, string>,
  banksTitle: (up: number, down: number, all: number) =>
    up === 0 && down === 0
      ? `Aucune des ${all} banques centrales suivies n'a changé son taux en trois mois.`
      : up === 0
        ? `En trois mois, ${down} banques centrales sur ${all} ont baissé leur taux, aucune ne l'a relevé.`
        : `En trois mois, ${up} banques centrales sur ${all} ont relevé leur taux, ${down === 0 ? "aucune ne l'a baissé" : down === 1 ? "une seule l'a baissé" : `${down} l'ont baissé`}.`,
  banksSub: (date: string, change: number, move: string, usual: string) =>
    `Le ${date}, la BCE a ${change > 0 ? `relevé le sien de ${change} pb` : change < 0 ? `baissé le sien de ${-change} pb` : "laissé le sien inchangé"} : le taux à 2 ans a bougé de ${move} pb ce jour-là, contre ${usual} un jour ordinaire.`,
  banksHead: ["Banque centrale", "Taux", "Dernier geste", "En vigueur depuis", "Sur 1 an, points"],
  banksNote: "Source : Banque des règlements internationaux, sauf la BCE. Clique sur une ligne pour voir 10 ans.",
  banksMissing: "La Banque des règlements internationaux n'a pas répondu : seule la BCE est affichée. Réessaie avec le bouton ↻.",
  dataUntil: (date: string) => `au ${date}`,
  ecbDashed: "BCE en pointillés",
  reactionsTitle: "Réaction aux décisions de la BCE",
  maturities: { two: "Taux à 2 ans", ten: "Taux à 10 ans" } as Record<string, string>,
  decisions: ["Taux relevé", "Taux inchangé", "Taux baissé"],
  rateDecision: (change: number) => (change > 0 ? `taux relevé de ${change} pb` : change < 0 ? `taux baissé de ${-change} pb` : "taux inchangé"),
  rateUnknown: "taux pas encore connu",
  reactionReadout: (date: string, decision: string, maturity: string, move: string) => `${date} : ${decision}. ${maturity} : ${move}`,
  basisPoints: (value: string) => `${value} pb`,
  ordinaryBand: (value: string) => `Jour ordinaire : ± ${value} pb`,
  reactionScore: (decision: string, ordinary: string, count: number) =>
    `Mouvement moyen : ${decision} pb les ${count} jours de décision, ${ordinary} pb les autres jours. Taux des États notés AAA, de la veille au soir au soir même : les autres nouvelles du jour comptent aussi.`,
  banksSource: "Sources : Banque des règlements internationaux, BCE ; calculs Glaux",

  // Remonter le temps
  timeLoading: "Chargement de 25 ans d'histoire… Quelques secondes la première fois.",
  timePlay: "Rejouer",
  timeBack: "Aujourd'hui",
  timeToday: (value: string) => `auj. ${value}`,
  timeFigures: ["Inflation", "Chômage", "PIB, sur 1 an", "Taux de la BCE", "Taux à 10 ans"],
  timeEvents: {
    euro: ["Euro", "les pièces et les billets en euros entrent en circulation"],
    lehman: ["Lehman", "faillite de la banque Lehman Brothers"],
    greece: ["Grèce", "premier plan d'aide à la Grèce"],
    draghi: ["Draghi", "la BCE promet de tout faire pour sauver l'euro"],
    negative: ["Taux négatif", "le taux de dépôt de la BCE passe sous zéro"],
    covid: ["Covid", "premiers confinements en Europe"],
    ukraine: ["Ukraine", "invasion de l'Ukraine par la Russie"],
  } as Record<string, [string, string]>,
  timeNow: (now: string, then: string) => `Le passé qui ressemble le plus à ${now}\u00a0: ${then}.`,
  timeUnseen: (now: string) => `${now[0].toUpperCase()}${now.slice(1)} ne ressemble à aucun autre moment depuis 2001.`,
  timeSub: "Fais glisser la barre du bas pour revenir à n'importe quel mois depuis 2001, ou clique sur Rejouer.",
  timeExpects: (year: number, expected: string) => `La BCE prévoit ${expected} d'inflation pour ${year}.`,
  timeThen: (when: string, year: number, expected: string, actual: string) =>
    `En ${when}, la BCE prévoyait ${expected} d'inflation pour ${year}. Ce fut ${actual}.`,
  timeSubThen: (month: string) => `La zone euro en ${month}, et aujourd'hui`,
  timeForecastTitle: (edition: string) => `Prévisions de la BCE de ${edition}, et la suite`,
  timeForecasts: { hicp: "Inflation", gdp: "Croissance", unemployment: "Chômage" } as Record<string, string>,
  timeExpected: "Prévu",
  timeActual: "Réel",
  timeForecastUnit: "Moyennes annuelles, en %.",
  timeNoForecast: "La BCE ne publiait pas encore cette prévision.",
  timeSeeMap: (month: string) => `Voir la carte d'Europe en ${month}`,
  timeForecastNote: (gap: string, year: number, season: string, error: string, count: number) =>
    `${gap ? `Écart pour ${year} : ${gap} ${parseFloat(gap) < 2 ? "point" : "points"}. ` : ""}D'habitude, les prévisions de ${season} pour l'année suivante se trompent de ${error} point (moyenne de ${count} années, chiffres révisés).`,
  timeViews: { episodes: "Quand a-t-on déjà vu ça ?", travel: "Ce que la BCE prévoyait" } as Record<string, string>,
  timePastSub: (count: number) => `10 mesures de la zone euro, comparées à celles de ${count} mois depuis 2001.`,
  timeSolid: "Résultat solide\u00a0: le premier épisode reste le même si on retire n'importe laquelle des 10 mesures.",
  timeFragile: (names: string[]) =>
    names.length > 2
      ? `Résultat fragile\u00a0: un autre épisode passe devant selon la mesure qu'on retire (${names.length} sur 10).`
      : `À prendre avec prudence\u00a0: un autre épisode passe devant sans ${names.join(" ou sans ")}.`,
  timeNone: "Aucun de ces épisodes n'est vraiment proche\u00a0: la situation était sans équivalent.",
  timeLater: (now: string, then: string) => `Le mois qui ressemble le plus à ${now} est venu après\u00a0: ${then}.`,
  timeLaterSub: (count: number) => `Chiffres depuis 2001 : le passé est trop court, 10 mesures sont comparées aux ${count} mois qui ont suivi.`,
  timeResemblance: ["très proche", "proche", "assez loin", "loin"],
  timeLikeness: "Ressemblance",
  timeLikenessHint: "Écart moyen des 10 mesures, chacune rapportée à ses variations habituelles depuis 2001.",
  timeJump: (month: string) => `Aller en ${month}`,
  timeMeasures: {
    hicp: ["Inflation", "Hausse des prix sur 1 an"],
    core: ["Inflation sous-jacente", "Hors énergie et alimentation, sur 1 an"],
    energy: ["Prix de l'énergie, sur 1 an", "Composante énergie de l'inflation"],
    deposit: ["Taux de dépôt de la BCE", "À la fin du mois"],
    deposit_change: ["Taux de la BCE, sur 1 an", "Variation sur 1 an, en points"],
    slope: ["Taux à 10 ans moins taux BCE", "Taux à 10 ans moyen de la zone euro, moins le taux de dépôt, en points"],
    unemployment: ["Chômage", "En % des actifs"],
    unemployment_change: ["Chômage, sur 1 an", "Variation sur 1 an, en points"],
    esi: ["Climat économique", "Enquête de la Commission européenne ; 100 : moyenne de longue période"],
    industry: ["Industrie, sur 1 an", "Production industrielle, hors construction"],
  } as Record<string, [string, string]>,
  timeWithout: {
    hicp: "l'inflation", core: "l'inflation sous-jacente", energy: "les prix de l'énergie", deposit: "le taux de dépôt",
    deposit_change: "la variation du taux de la BCE", slope: "l'écart entre taux à 10 ans et taux de la BCE", unemployment: "le chômage",
    unemployment_change: "la variation du chômage", esi: "le climat économique", industry: "l'industrie",
  } as Record<string, string>,
  timeTableKey: "En gris : les mesures vraiment différentes. Clique sur un mois pour t'y rendre. Un chiffre pas encore publié est remplacé par le dernier connu.",
  timeFollowedTitle: "Ce qui a suivi",
  timeFollowed: { hicp: "Inflation", unemployment: "Chômage", deposit: "Taux de la BCE", esi: "Climat" } as Record<string, string>,
  timeOffset: (months: number) => (months === 0 ? "Mois comparé" : (Math.abs(months) % 12 ? `${months > 0 ? "+" : "−"}${Math.abs(months)} mois` : `${months > 0 ? "+" : "−"}${Math.abs(months) / 12} an${Math.abs(months) > 12 ? "s" : ""}`)),
  timeFollowedNote: (name: string, month: string, start: string, one: string, two: string) =>
    `L'épisode le plus proche, ${month}, en orange. ${name} : ${start}, puis ${one} un an plus tard et ${two} deux ans plus tard.`,
  timeCaution: "Une ressemblance n'est pas une prévision : la suite a dépendu de chocs que ces chiffres n'annonçaient pas.",
  timeSource: "Sources : Eurostat, BCE ; carte Natural Earth ; calculs Glaux",

  // Carte d'Europe
  europe: {
    hicp: "Inflation",
    unemployment: "Chômage",
    gdp_yoy: "PIB sur 1 an",
    yield: "Taux à 10 ans",
    debt: "Dette",
    deficit: "Solde public",
  } as Record<string, string>,
  europeTitle: {
    hicp: (when: string, low: string, high: string) => `${when}, l'inflation va de ${low} à ${high}.`,
    unemployment: (when: string, low: string, high: string) => `${when}, le chômage va de ${low} à ${high}.`,
    gdp_yoy: (when: string, low: string, high: string) => `${when}, la croissance sur 1 an va de ${low} à ${high}.`,
    yield: (when: string, low: string, high: string) => `${when}, le taux à 10 ans va de ${low} à ${high}.`,
    debt: (when: string, low: string, high: string) => `${when}, la dette publique va de ${low} à ${high}, en % du PIB.`,
    deficit: (when: string, low: string, high: string) => `${when}, le solde public va de ${low} à ${high}, en % du PIB.`,
  } as Record<string, (when: string, low: string, high: string) => string>,
  europeNote: {
    yield: "Ce que paie un État pour emprunter à 10 ans, en moyenne sur le mois.",
    debt: "Seuil européen : 60 % du PIB.",
    deficit: "Corrigé des variations saisonnières. Limite européenne : 3 % de déficit.",
  } as Record<string, string>,
  replay: "Rejouer",
  pause: "Pause",
  dateLabel: "Date",
  euroDashed: "zone euro en pointillés",
  mapAria: "Carte de l'Union européenne",
  under: (value: string) => `< ${value}`,
  between: (low: string, high: string) => `${low} à ${high}`,
  over: (value: string) => `> ${value}`,
  countries: {
    BE: "Belgique", BG: "Bulgarie", CZ: "Tchéquie", DK: "Danemark", DE: "Allemagne", EE: "Estonie", IE: "Irlande",
    EL: "Grèce", ES: "Espagne", FR: "France", HR: "Croatie", IT: "Italie", CY: "Chypre", LV: "Lettonie", LT: "Lituanie",
    LU: "Luxembourg", HU: "Hongrie", MT: "Malte", NL: "Pays-Bas", AT: "Autriche", PL: "Pologne", PT: "Portugal",
    RO: "Roumanie", SI: "Slovénie", SK: "Slovaquie", FI: "Finlande", SE: "Suède",
  } as Record<string, string>,
  inCountry: (code: string, name: string) => {
    const special: Record<string, string> = { DK: "au ", LU: "au ", PT: "au ", NL: "aux ", CY: "à ", MT: "à " };
    return `${special[code] ?? "en "}${name}`;
  },

  // Simulateur
  simulatorTitle: (value: string, year: number) => `Avec ces hypothèses, l'inflation serait de ${value} fin ${year}.`,
  simulatorSub: (month: string) =>
    `Choisis à quel rythme les prix montent à partir de ${month}, en % par an. Glaux ajoute les saisons et calcule l'inflation mois par mois.`,
  paceHint: (value: string) => `Rythme des 6 derniers mois : ${value}`,
  presets: {
    stable: "Énergie stable",
    recent: "Rythme des 6 derniers mois",
    shock: "Nouveau choc : énergie +20 %",
    ease: "Reflux : énergie −15 %",
  } as Record<string, string>,
  simulatorChart: "Inflation sur 1 an et contribution de chaque composante",
  simulated: "Simulation",
  ecbPath: "BCE, moyenne du trimestre",
  ecbScenario: "Trajectoire de la BCE",
  scenarios: {
    baseline: "Scénario central",
    milder: "Énergie moins chère",
    adverse: "Énergie plus chère",
    severe: "Choc sévère",
    none: "Ne pas l'afficher",
  } as Record<string, string>,
  average: (year: number) => `inflation moyenne en ${year}, simulée`,
  ecbAverage: (year: number, edition: string) => `prévision de la BCE pour ${year} (${edition})`,
  ecbOther: (year: number, scenario: string) => `scénario de la BCE pour ${year} : ${scenario.toLowerCase()}`,
  versusEcb: (gap: number) =>
    `d'écart avec la BCE : ${gap < -0.05 ? "ton inflation est plus basse" : gap > 0.05 ? "ton inflation est plus haute" : "même résultat"}`,
  points: (value: string) => `${value} pt`,
  simulatorLimits:
    "Un outil pour raisonner, pas une prévision : les composantes sont indépendantes, alors qu'un choc d'énergie finit par passer dans les autres prix. Les derniers poids connus sont gardés.",
  simulatorSource: "Sources : Eurostat (indices et poids), BCE (projections) ; calculs Glaux",
  europeSource: "Source : Eurostat ; carte Natural Earth",

  // Sources
  sourcesTitle: "Que des sources officielles, et des calculs recoupés",
  sourcesHead: ["Source", "Ce qu'elle fournit", "Statut"],
  sourcesRows: [
    ["Eurostat", "Inflation, chômage, PIB, industrie, ventes, dette, déficit, enquêtes de la Commission", "Office statistique de l'Union européenne"],
    ["BCE", "Taux directeurs, taux de marché, monnaie, crédit, change, projections", "Banque centrale, producteur des données"],
    ["Banque des règlements internationaux", "Taux directeurs de 15 banques centrales hors zone euro", "Institution des banques centrales, d'après leurs données"],
    ["Commission européenne", "Chômage d'équilibre, pour la règle de Taylor", "Estimation, pas une mesure"],
    ["Fed de New York, BLS", "Taux, inflation et chômage américains", "Producteurs officiels aux États-Unis"],
    ["BCE, Eurostat, Insee, Fed", "Actualités : titre, date et lien", "Flux publics des institutions elles-mêmes"],
  ],
  checks: "Contrôles faits",
  checksRows: [
    ["0,02 point", "Écart maximal entre la décomposition de l'inflation calculée par Glaux et celle d'Eurostat, sur 480 valeurs (2016 à 2025)."],
    ["0,05 point", "Écart maximal entre la somme des composantes et l'inflation publiée, de 2016 à novembre 2026 : l'ordre de grandeur de l'arrondi."],
    ["58 mois", "Prix et chômage des 8 pays suivis identiques à la BCE et chez Eurostat."],
    ["105 éditions", "Prévisions de la BCE depuis décembre 2000, relevées dans sa base de données et recomptées : aucune différence."],
  ],
  limits: "Limites à connaître",
  limitsRows: [
    ["Révisions", "Le PIB et l'industrie sont corrigés après leur première publication."],
    ["Retour en arrière", "Remonter le temps montre les chiffres révisés d'aujourd'hui, pas ceux connus à l'époque ; les prévisions de la BCE, elles, sont d'époque."],
    ["Enquêtes", "Le climat économique et la confiance mesurent des opinions, pas une production."],
    ["Estimations", "Le chômage d'équilibre et le taux neutre ne s'observent pas : ils changent selon la méthode."],
  ],
  notAdvice: "Glaux présente des statistiques publiques. Ceci n'est pas un conseil en investissement.",
};

type Texts = typeof fr;

const en: Texts = {
  screens: {
    today: "Today",
    time: "Time machine",
    press: "News",
    calendar: "Calendar and surprises",
    banks: "Central banks",
    europe: "Map of Europe",
    simulator: "Inflation simulator",
    map: "Euro area and countries",
    sheet: "Euro area and countries",
    taylor: "Taylor rule",
    debt: "Public debt",
    journal: "My forecasts",
    sources: "Sources and checks",
  },
  menu: "Screens",
  helpTitle: "Understand",
  helpPlaceholder: "A word, a question…",
  helpClose: "Close",
  helpHere: (screen) => `On this screen: ${screen}`,
  helpAll: "Other topics",
  helpFound: (count) => (count > 1 ? "Answers" : "Answer"),
  helpNothing: "Nothing written about that. Try a simpler word, such as “inflation”, “debt” or “Taylor”. The full calculations are on the Methodology page of the website.",
  helpNow: "Right now, euro area.",
  helpFigure: (name, value, date, share) =>
    `${name.replace(", euro area", "")}: ${value} (${date}). ${
      share >= 100 ? "At a 10-year high." : share <= 0 ? "At a 10-year low." : `Higher than ${share}% of the figures of the last 10 years.`
    }`,
  helpOpen: (screen) => `Open: ${screen}`,
  groups: { follow: "Follow", compare: "Compare", simulate: "Simulate" },
  countryViews: { map: "13 months of figures", sheet: "Sheet and charts" },
  mapHeadline: (name, high, low, total) =>
    high + low === 0
      ? `${name}: none of the ${total} indicators at an extreme level.`
      : `${name}: out of ${total} indicators, ${high === 0 ? "none very high" : `${high} very high`} and ${low === 0 ? "none very low" : `${low} very low`}.`,
  mapHeadlineSub: (high, low) =>
    [high.length ? `Very high: ${high.join(", ")}.` : "", low.length ? `Very low: ${low.join(", ")}.` : ""].filter(Boolean).join(" "),
  sheetHeadline: (name, inflation, growth, unemployment) =>
    `${name}: ${inflation} inflation, ${growth} growth, ${unemployment} unemployment.`,
  appearance: "Appearance",
  dark: "Dark",
  light: "Light",
  loading: "Loading…",
  unavailable: "Data unavailable for now. Check your connection, then try again with the ↻ button.",

  headlineInflation: (value, change) => `Inflation ${change < 0 ? "eases to" : change > 0 ? "rises to" : "stays at"} ${value}.`,
  headlineUnusual: (name, highest, year) => ` ${name} at its ${highest ? "highest" : "lowest"} since ${year}.`,
  headlineEnergy: (share) => ` Energy accounts for ${share} of it.`,
  todaySub: (date) => `Euro area, figures available on ${date}`,
  names: {
    gdp_yoy: "GDP, 1 year",
    industry: "Industrial production, 1 year",
    loans_nfc: "Loans to companies, 1 year",
    yield_10y: "10-year yield, euro area",
    spread_fr: "France-Germany 10-year spread",
    deposit_rate: "ECB deposit rate",
    unemployment: "Unemployment",
    esi: "Economic sentiment",
  },
  colLatest: "Latest",
  colBefore: "Before",
  colFiveYears: "5 years",
  colPlace: "10-year range",
  colEcb: (year) => `ECB, ${year}`,
  ecbHint: (year) => `ECB projection, ${year} average.`,
  placeHint: (percent, low, high, since) => `Higher than ${percent}% of values since ${since}. From ${low} to ${high}.`,
  placeKey: "10-year range: the bar is the latest figure, the grey band the middle half. Orange: the highest 10%; blue: the lowest 10%.",
  moreRows: (count) => `See all ${count} indicators`,
  fewerRows: "See the essentials",
  todaySource: "Sources: ECB, Eurostat; Glaux calculations",
  breakdown: "What drives inflation",
  parts: ["Energy", "Services", "Food", "Goods"],
  headline: "Total inflation",
  breakdownReadout: (month, total, energy, services) => `${month}: ${total}, of which energy ${energy}, services ${services}`,
  unusual: "Out of the ordinary",
  unusualText: (value, highest, since) => `${value}, ${highest ? "highest" : "lowest"} since ${since}`,
  unusualRecord: (value, highest, from) => `${value}, ${highest ? "highest" : "lowest"} since the series began (${from})`,
  unusualNone: "No figure at its highest or lowest in 2 years or more.",
  unusualChance: (extreme, compared, chance) =>
    `${extreme} of ${compared} series are in the highest or lowest 5% of their last 10 years. Chance alone would give about ${chance}${
      extreme > chance * 1.5 ? ": this month is truly unusual." : ": overall, a normal month."
    }`,
  spreadName: (country) => `${country}-\u2060Germany yield spread`,
  comingUp: "Coming up",
  expected: (value) => `${value} expected by the ECB`,
  lastKnown: (value) => `latest: ${value}`,
  depositNow: (value) => `Deposit rate: ${value}`,
  allSurprises: "See the calendar and surprises",
  allPress: "See all news",
  open: "Open in the browser",

  pressTitle: "Economic news",
  pressSub: "Published by the ECB, Eurostat, Insee and the Fed, in their own language. Click to open the original page.",
  sources: { ecb: "ECB", eurostat: "Eurostat", insee: "Insee", fed: "Fed" },
  topics: {
    policy: "Monetary policy",
    prices: "Prices",
    activity: "Activity",
    jobs: "Jobs",
    finance: "Debt and credit",
    other: "Other",
  },
  all: "All",
  pressSource: "Source",
  pressTopic: "Topic",
  pressNone: "No news for this choice in the last 60 days.",
  pressAt: (time) => `Checked at ${time}`,
  today: "Today",
  yesterday: "Yesterday",

  calendarTitle: (month, actual, expected, gap) =>
    Math.abs(gap) < 0.15
      ? `Inflation ${month} came out as the ECB expected: ${actual}.`
      : `Inflation ${month} came out ${gap > 0 ? "above" : "below"} what the ECB expected: ${actual} instead of ${expected}.`,
  calendarFallback: "Next releases",
  calendarSub: "What the ECB expects before each release, and the surprise once the figure is out. Click a release for its full page.",
  indicators: { hicp: "Inflation", core_inflation: "Core inflation", gdp_qoq: "GDP, 1 quarter" },
  ecbDecision: "ECB decision",
  colDate: "Date",
  colRelease: "Release",
  colExpected: "Expected by the ECB",
  colPrevious: "Latest figure",
  justOut: "Just out",
  surprises: "Expected and published, last 12 months",
  surpriseKey: { expected: "Expected by the ECB", actual: "Published" },
  surpriseReadout: (period, expected, actual, gap) => `${period}: ${expected} expected, ${actual} published (${gap})`,
  surpriseScore: (error, above, below, count) =>
    `Average gap: ${error} point. Higher than expected ${above} times out of ${count}, lower ${below} times.`,
  methodTitle: "How the expected figure is worked out",
  method:
    "The ECB projects quarterly averages. A month's expected figure is what it takes to reach that average once published months are taken out, using the last projections released before the figure. This is Glaux's own calculation; a 0.1-point gap can come from rounding.",
  edition: (date) => `Latest edition: ${date}`,

  taylorTitle: (rule, rate, same) =>
    same ? `The Taylor rule gives ${rule}, about the same as the ECB (${rate}).` : `The Taylor rule gives ${rule}. The ECB is at ${rate}.`,

  euroArea: "Euro area",
  debtRising: (name, level, _value, gap) => `${name}: debt has reached ${level} of GDP. It would take ${gap} more points of GDP a year to stabilise it.`,
  debtFalling: (name, level, _value, gap) => `${name}: debt stands at ${level} of GDP. The primary balance is ${gap} points above what it takes to stabilise it.`,
  debtStable: (name, level) => `${name}: debt stands at ${level} of GDP, roughly stable at the current pace.`,
  debtSub: (rate, growth, gap) =>
    gap > 0.05
      ? `The rate paid on debt (${rate}) is above nominal growth (${growth}). Even with a balanced budget before interest, debt would rise.`
      : gap < -0.05
        ? `Nominal growth (${growth}) is above the rate paid on debt (${rate}), which eases the debt burden.`
        : `The rate paid on debt and nominal growth are at the same level (${rate}).`,
  debtHead: [
    ["Country", ""],
    ["Debt", "Public debt, as a % of GDP"],
    ["1 year", "Change in debt, in points of GDP"],
    ["Balance", "Public balance over the last 4 quarters, as a % of GDP"],
    ["Rate paid", "Interest over the last 4 quarters, relative to debt a year earlier"],
    ["Growth", "Nominal GDP growth, inflation included, over 4 quarters"],
    ["Primary", "Primary balance: public balance before interest, as a % of GDP"],
    ["Missing", "Points of GDP missing from the primary balance to stabilise debt; negative: debt falls"],
  ],
  debtNote: (period) => `Figures as of ${period}. Click a country to see its charts.`,
  debtRates: (name) => `Rate paid and growth, ${name}`,
  rateKey: "Rate paid on debt",
  growthKey: "Nominal growth",
  debtPath: (name) => `Debt in 10 years, ${name}`,
  projected: "projection",
  debtLevers: { growth: "Growth", market: "Borrowing rate", primary: "Primary balance" },
  debtGrowthHint: (now, average) => `Inflation included. Last 4 quarters: ${now}; 10-year average: ${average}`,
  debtMarketHint: (rate, month, years) => `Rate on new borrowing over one year. 12-month average in ${month}: ${rate}. Average maturity of debt: ${years} years`,
  debtPrimaryHint: (now) => `Public balance before interest, reached in 5 years. Today: ${now}`,
  debtPresets: { recent: "Same as the last 12 months", average: "10-year average growth", shock: "Rates + 2 points", stable: "Stabilise debt" },
  debtThen: (year, now) => `of GDP: debt in ${year}, against ${now} today`,
  interestThen: (year, now) => `of GDP: interest in ${year}, against ${now} today`,
  stableThen: (now) => `% of GDP: the primary balance that would stabilise debt, against ${now} today`,
  debtLimits: "A calculation, not a forecast: three settings, held for 10 years. Fiscal tightening would also slow growth, which is not counted.",
  debtSource: "Sources: Eurostat, ECB; Glaux calculations",

  banks: {
    XM: "ECB", US: "Fed (United States)", GB: "United Kingdom", JP: "Japan", CH: "Switzerland", CA: "Canada", AU: "Australia",
    SE: "Sweden", NO: "Norway", DK: "Denmark", PL: "Poland", CZ: "Czechia", HU: "Hungary", CN: "China", IN: "India",
    BR: "Brazil",
  },
  bankRates: {
    XM: "Deposit rate",
    US: "Federal funds rate, upper limit",
    GB: "Bank Rate",
    JP: "Overnight rate targeted by the Bank of Japan",
    CH: "SNB policy rate",
    CA: "Bank of Canada target rate",
    AU: "Reserve Bank of Australia cash rate target",
    SE: "Riksbank policy rate",
    NO: "Norges Bank policy rate",
    DK: "Danmarks Nationalbank certificates of deposit",
    PL: "National Bank of Poland reference rate",
    CZ: "2-week repo rate",
    HU: "Magyar Nemzeti Bank base rate",
    CN: "1-year loan prime rate",
    IN: "Reserve Bank of India repo rate",
    BR: "Selic target rate",
  },
  banksTitle: (up, down, all) =>
    up === 0 && down === 0
      ? `None of the ${all} central banks covered has changed its rate in three months.`
      : up === 0
        ? `In three months, ${down} of ${all} central banks have cut their rate and none has raised it.`
        : `In three months, ${up} of ${all} central banks have raised their rate, ${down === 0 ? "none has cut it" : down === 1 ? "only one has cut it" : `${down} have cut it`}.`,
  banksSub: (date, change, move, usual) =>
    `On ${date}, the ECB ${change > 0 ? `raised its rate by ${change} bp` : change < 0 ? `cut its rate by ${-change} bp` : "left its rate unchanged"}: the 2-year yield moved ${move} bp that day, against ${usual} on an ordinary day.`,
  banksHead: ["Central bank", "Rate", "Last move", "In force since", "Over 1 year, points"],
  banksNote: "Source: Bank for International Settlements, except the ECB. Click a row to see 10 years.",
  banksMissing: "The Bank for International Settlements did not answer: only the ECB is shown. Try again with the ↻ button.",
  dataUntil: (date) => `as of ${date}`,
  ecbDashed: "ECB dashed",
  reactionsTitle: "Reaction to ECB decisions",
  maturities: { two: "2-year yield", ten: "10-year yield" },
  decisions: ["Rate raised", "Rate unchanged", "Rate cut"],
  rateDecision: (change) => (change > 0 ? `rate raised by ${change} bp` : change < 0 ? `rate cut by ${-change} bp` : "rate unchanged"),
  rateUnknown: "rate not known yet",
  reactionReadout: (date, decision, maturity, move) => `${date}: ${decision}. ${maturity}: ${move}`,
  basisPoints: (value) => `${value} bp`,
  ordinaryBand: (value) => `Ordinary day: ± ${value} bp`,
  reactionScore: (decision, ordinary, count) =>
    `Average move: ${decision} bp on the ${count} decision days, ${ordinary} bp on other days. AAA-rated government yields, from the previous evening to that evening: other news of the day counts too.`,
  banksSource: "Sources: Bank for International Settlements, ECB; Glaux calculations",

  timeLoading: "Loading 25 years of history… A few seconds the first time.",
  timePlay: "Replay",
  timeBack: "Today",
  timeToday: (value) => `now ${value}`,
  timeFigures: ["Inflation", "Unemployment", "GDP, 1 year", "ECB rate", "10-year yield"],
  timeEvents: {
    euro: ["Euro", "euro coins and notes enter circulation"],
    lehman: ["Lehman", "Lehman Brothers goes bankrupt"],
    greece: ["Greece", "first aid plan for Greece"],
    draghi: ["Draghi", "the ECB pledges to save the euro at any cost"],
    negative: ["Below zero", "the ECB deposit rate goes below zero"],
    covid: ["Covid", "first lockdowns in Europe"],
    ukraine: ["Ukraine", "Russia invades Ukraine"],
  },
  timeNow: (now, then) => `The past month most like ${now}: ${then}.`,
  timeUnseen: (now) => `${now} looks like no other time since 2001.`,
  timeSub: "Drag the bar below to go back to any month since 2001, or click Replay.",
  timeExpects: (year, expected) => `The ECB expects ${expected} inflation for ${year}.`,
  timeThen: (when, year, expected, actual) => `In ${when}, the ECB expected ${expected} inflation for ${year}. It was ${actual}.`,
  timeSubThen: (month) => `The euro area in ${month}, and now`,
  timeForecastTitle: (edition) => `ECB projections of ${edition}, and what came next`,
  timeForecasts: { hicp: "Inflation", gdp: "Growth", unemployment: "Unemployment" },
  timeExpected: "Expected",
  timeActual: "Actual",
  timeForecastUnit: "Annual averages, in %.",
  timeNoForecast: "The ECB did not publish this projection yet.",
  timeSeeMap: (month) => `See the map of Europe in ${month}`,
  timeForecastNote: (gap, year, season, error, count) =>
    `${gap ? `Gap for ${year}: ${gap} points. ` : ""}${season} projections for the following year are usually off by ${error} points (average of ${count} years, revised figures).`,
  timeViews: { episodes: "When have we seen this before?", travel: "What the ECB expected" },
  timePastSub: (count) => `10 euro area measures, compared with those of ${count} months since 2001.`,
  timeSolid: "Solid result: the first episode stays the same whichever of the 10 measures is removed.",
  timeFragile: (names) =>
    names.length > 2
      ? `Fragile result: another episode comes first depending on the measure removed (${names.length} out of 10).`
      : `Treat with caution: another episode comes first without ${names.join(" or without ")}.`,
  timeNone: "None of these episodes is really close: the situation was one of a kind.",
  timeLater: (now, then) => `The month most like ${now} came later: ${then}.`,
  timeLaterSub: (count) => `Figures start in 2001: the past is too short, so 10 measures are compared with the ${count} months that followed.`,
  timeResemblance: ["very close", "close", "rather far", "far"],
  timeLikeness: "Resemblance",
  timeLikenessHint: "Average gap across the 10 measures, each scaled by its usual variation since 2001.",
  timeJump: (month) => `Go to ${month}`,
  timeMeasures: {
    hicp: ["Inflation", "Price rise over 1 year"],
    core: ["Core inflation", "Excluding energy and food, over 1 year"],
    energy: ["Energy prices, 1 year", "Energy component of inflation"],
    deposit: ["ECB deposit rate", "At the end of the month"],
    deposit_change: ["ECB rate, 1-year change", "In points"],
    slope: ["10-year yield minus ECB rate", "Average euro area 10-year yield minus the deposit rate, in points"],
    unemployment: ["Unemployment", "In % of the labour force"],
    unemployment_change: ["Unemployment, 1-year change", "In points"],
    esi: ["Economic sentiment", "European Commission survey; 100: long-term average"],
    industry: ["Industry, 1 year", "Industrial production, excluding construction"],
  },
  timeWithout: {
    hicp: "inflation", core: "core inflation", energy: "energy prices", deposit: "the deposit rate",
    deposit_change: "the change in the ECB rate", slope: "the gap between the 10-year yield and the ECB rate", unemployment: "unemployment",
    unemployment_change: "the change in unemployment", esi: "economic sentiment", industry: "industry",
  },
  timeTableKey: "In grey: measures that really differ. Click a month to go there. A figure not yet published is replaced by the latest known one.",
  timeFollowedTitle: "What came next",
  timeFollowed: { hicp: "Inflation", unemployment: "Unemployment", deposit: "ECB rate", esi: "Sentiment" },
  timeOffset: (months) => (months === 0 ? "Month compared" : (Math.abs(months) % 12 ? `${months > 0 ? "+" : "−"}${Math.abs(months)} months` : `${months > 0 ? "+" : "−"}${Math.abs(months) / 12} year${Math.abs(months) > 12 ? "s" : ""}`)),
  timeFollowedNote: (name, month, start, one, two) =>
    `The closest episode, ${month}, is in orange. ${name}: ${start}, then ${one} a year later and ${two} two years later.`,
  timeCaution: "A resemblance is not a forecast: what followed depended on shocks these figures did not announce.",
  timeSource: "Sources: Eurostat, ECB; Natural Earth map; Glaux calculations",

  europe: { hicp: "Inflation", unemployment: "Unemployment", gdp_yoy: "GDP, 1 year", yield: "10-year yield", debt: "Debt", deficit: "Public balance" },
  europeTitle: {
    hicp: (when, low, high) => `${when}, inflation ranges from ${low} to ${high}.`,
    unemployment: (when, low, high) => `${when}, unemployment ranges from ${low} to ${high}.`,
    gdp_yoy: (when, low, high) => `${when}, 1-year growth ranges from ${low} to ${high}.`,
    yield: (when, low, high) => `${when}, 10-year yields range from ${low} to ${high}.`,
    debt: (when, low, high) => `${when}, public debt ranges from ${low} to ${high}, as a % of GDP.`,
    deficit: (when, low, high) => `${when}, the public balance ranges from ${low} to ${high}, as a % of GDP.`,
  },
  europeNote: { yield: "What a government pays to borrow for 10 years, monthly average.", debt: "EU threshold: 60% of GDP.", deficit: "Seasonally adjusted. EU limit: a 3% deficit." },
  replay: "Replay",
  pause: "Pause",
  dateLabel: "Date",
  euroDashed: "euro area dashed",
  mapAria: "Map of the European Union",
  under: (value) => `< ${value}`,
  between: (low, high) => `${low} to ${high}`,
  over: (value) => `> ${value}`,
  countries: {
    BE: "Belgium", BG: "Bulgaria", CZ: "Czechia", DK: "Denmark", DE: "Germany", EE: "Estonia", IE: "Ireland",
    EL: "Greece", ES: "Spain", FR: "France", HR: "Croatia", IT: "Italy", CY: "Cyprus", LV: "Latvia", LT: "Lithuania",
    LU: "Luxembourg", HU: "Hungary", MT: "Malta", NL: "Netherlands", AT: "Austria", PL: "Poland", PT: "Portugal",
    RO: "Romania", SI: "Slovenia", SK: "Slovakia", FI: "Finland", SE: "Sweden",
  },
  inCountry: (code, name) => (code === "NL" ? `in the ${name}` : `in ${name}`),

  simulatorTitle: (value, year) => `On these assumptions, inflation would be ${value} at the end of ${year}.`,
  simulatorSub: (month) =>
    `Choose how fast prices rise from ${month} on, in % per year. Glaux adds the seasons and works out inflation month by month.`,
  paceHint: (value) => `Pace of the last 6 months: ${value}`,
  presets: {
    stable: "Stable energy",
    recent: "Pace of the last 6 months",
    shock: "New shock: energy +20%",
    ease: "Easing: energy −15%",
  },
  simulatorChart: "1-year inflation and each component's contribution",
  simulated: "Simulation",
  ecbPath: "ECB, quarterly average",
  ecbScenario: "ECB path",
  scenarios: {
    baseline: "Baseline",
    milder: "Cheaper energy",
    adverse: "Costlier energy",
    severe: "Severe shock",
    none: "Hide it",
  },
  average: (year) => `average inflation in ${year}, simulated`,
  ecbAverage: (year, edition) => `ECB projection for ${year} (${edition})`,
  ecbOther: (year, scenario) => `ECB scenario for ${year}: ${scenario.toLowerCase()}`,
  versusEcb: (gap) =>
    `gap with the ECB: ${gap < -0.05 ? "your inflation is lower" : gap > 0.05 ? "your inflation is higher" : "same result"}`,
  points: (value) => `${value} pt`,
  simulatorLimits:
    "A tool to think with, not a forecast: components are independent here, whereas an energy shock ends up in other prices. The latest known weights are kept.",
  simulatorSource: "Sources: Eurostat (indices and weights), ECB (projections); Glaux calculations",
  europeSource: "Source: Eurostat; Natural Earth map",

  sourcesTitle: "Official sources only, and cross-checked calculations",
  sourcesHead: ["Source", "What it provides", "Status"],
  sourcesRows: [
    ["Eurostat", "Inflation, unemployment, GDP, industry, retail, debt, deficit, Commission surveys", "Statistical office of the European Union"],
    ["ECB", "Policy rates, market rates, money, credit, exchange rates, projections", "Central bank, producer of the data"],
    ["Bank for International Settlements", "Policy rates of 15 central banks outside the euro area", "Institution of the central banks, from their own data"],
    ["European Commission", "Equilibrium unemployment, for the Taylor rule", "An estimate, not a measurement"],
    ["New York Fed, BLS", "US rates, inflation and unemployment", "Official US producers"],
    ["ECB, Eurostat, Insee, Fed", "News: title, date and link", "Public feeds from the institutions themselves"],
  ],
  checks: "Checks done",
  checksRows: [
    ["0.02 point", "Largest gap between Glaux's inflation breakdown and Eurostat's, over 480 values (2016 to 2025)."],
    ["0.05 point", "Largest gap between the sum of components and published inflation, 2016 to November 2026: about the size of rounding."],
    ["58 months", "Prices and unemployment for the 8 countries identical at the ECB and at Eurostat."],
    ["105 editions", "ECB projections since December 2000, taken from its database and recounted: no difference."],
  ],
  limits: "Known limits",
  limitsRows: [
    ["Revisions", "GDP and industry are corrected after their first release."],
    ["Going back", "The time machine shows today's revised figures, not those known at the time; the ECB projections are those of the time."],
    ["Surveys", "Economic sentiment and confidence measure opinions, not output."],
    ["Estimates", "Equilibrium unemployment and the neutral rate cannot be observed: they change with the method."],
  ],
  notAdvice: "Glaux presents public statistics. This is not investment advice.",
};

/** Textes de la langue choisie dans Glaux. */
export function td(): Texts {
  return lang() === "fr" ? fr : en;
}
