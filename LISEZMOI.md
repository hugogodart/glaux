# Glaux

Tableau de bord macro de la zone euro, dans la barre des menus (Mac) et la zone de notification (Windows).
Tauri 2 : cœur en Rust (`src-tauri/`), interface en TypeScript (`src/`).

## Lancer en développement

```bash
cd chemin/vers/Glaux
npm install
npm run tauri dev
```

Ou double-clic sur `dev.command` (après un `chmod +x dev.command` la première fois).
Le premier lancement compile Rust : compte 3 à 5 minutes. Les suivants prennent quelques secondes.

## Premier lancement et accès au panneau (v0.6)

- **Écran d'accueil** (`src/welcome.ts`) : au premier lancement, Rust ouvre le panneau de lui-même (sinon
  l'utilisateur ne sait pas où est passée l'app). L'accueil dit où vit Glaux (barre des menus / zone de
  notification, avec la flèche ^ de Windows), donne le raccourci, légende les icônes de l'en-tête et propose
  deux cases cochées : ouverture au démarrage et alertes. « C'est parti » appelle `finish_welcome` : choix
  enregistrés, `welcomed: true` dans prefs.json, l'accueil ne revient plus. Les données de la BCE se
  téléchargent pendant la lecture (état affiché sous le bouton).
- **Autorisation des notifications (Mac)** : demandée après l'accueil si la case est cochée, plus au lancement.
- **Ouverture au démarrage** : module `tauri-plugin-autostart` (Mac : LaunchAgent). Case de l'accueil, puis
  « Ouvrir au démarrage de l'ordinateur » dans le menu de l'icône (clic droit). Sans effet en mode
  développement (sinon la session lancerait le binaire de `target/debug`).
- **Raccourci global** ⌃⌥G (Mac) / Ctrl+Alt+G (Windows) : ouvre ou ferme le panneau depuis n'importe quelle app
  (`tauri-plugin-global-shortcut`, `panel_shortcut` dans `main.rs`). Utile quand l'icône est cachée par
  l'encoche du MacBook ou dans les icônes masquées de Windows. Si un autre logiciel l'a déjà pris, Glaux
  continue sans.
- **Icône introuvable** : sans position connue de l'icône, le panneau s'ouvre dans le coin (en haut à droite sur
  Mac, en bas à droite sur Windows) au lieu de ne pas s'ouvrir.
- **Une seule instance** : relancer Glaux ouvre le panneau. Mac : `RunEvent::Reopen` (double-clic dans le
  Finder ou Launchpad) ; Windows : `tauri-plugin-single-instance`, pas de deuxième icône.
- **Premier téléchargement** : la liste affiche « Premier téléchargement des données de la BCE… » (ou un
  message d'échec avec le délai de réessai) au lieu d'une colonne de tirets.

## Tests

```bash
cd src-tauri
cargo test                          # calculs et lecture des CSV (hors ligne)
cargo test -- --ignored --nocapture # vrais téléchargements (Internet)
```

## Données

Sources : API publiques de la BCE et d'Eurostat (sans clé, sans compte).
- **BCE** (`src-tauri/src/ecb.rs`) : taux de dépôt, €STR, taux à 10 ans, courbe AAA, EUR/USD, M3, crédit, et taux à
  10 ans de 8 pays (Allemagne, France, Italie, Espagne, Grèce, Portugal, Belgique, Pays-Bas ; jeu `IRS`, moyennes
  mensuelles, publiées environ 3 semaines après la fin du mois). Pas de taux quotidien par pays à la BCE.
- **Eurostat** (`src-tauri/src/eurostat.rs`) : inflation, chômage, PIB, activité et enquêtes, zone euro et 8 pays.
  Jusqu'à la v0.8, inflation, chômage et PIB étaient lus sur le portail de la BCE, qui recopie Eurostat : prix et
  chômage des pays identiques (vérifié le 22/12/2026 sur 58 mois). Seul écart : le chômage passé de la zone euro, de
  0,1 point au plus avant fin 2025, car Eurostat compte les 21 pays actuels sur tout l'historique et la BCE ceux de
  chaque époque.
- Zone euro ou par pays (V3) : les lignes d'Eurostat existent pour les 8 pays.
  Dans la vue détail, des pastilles « ZE DE FR IT… » choisissent la zone euro ou un pays : la ligne du panneau
  affiche alors ce pays (« France · oct. 2026 ») et la courbe de la zone euro reste en pointillés pour
  comparer (vue détail et image exportée). Choix enregistré dans prefs.json (`countries`, commande
  `set_country`) ; les alertes et le taux directeur réel restent calculés sur la zone euro.
- Taux à 10 ans par pays (V3) : une ligne (« groupe » `yields`) pour 3 pays au plus, choisis par l'utilisateur
  (Allemagne, France, Italie par défaut), en %, variation en points ; juste après « Taux souverain 10 ans »
  (moyenne quotidienne de la zone euro), courbes superposées en vue détail et à l'export.
- PIB (v0.5) : croissance en volume sur 1 trimestre (`gdp_qoq`, affichée) et sur 1 an (`gdp_yoy`, masquée par
  défaut), jeu `namq_10_gdp` d'Eurostat, CVS-CJO, zone euro (21 pays, `EA21`) ou un des 8 pays. **Trimestriel** :
  dates « 2026-Q3 » (`Frequency::Quarterly` dans `data.rs`), affichées « T3 2026 » / « Q3 2026 ». Sous la
  valeur sur 1 trimestre, depuis la v0.6 : la croissance sur 1 an du même trimestre (« +1,3 % sur 1 an »,
  champ `annual` de `store.rs`), plus parlante que l'écart entre deux trimestres (repli : « sur 1 trimestre »).
- Depuis la V3 : inflation sous-jacente et des services, M3, crédit aux entreprises et aux ménages
  (jeu `BSI`, croissance sur 1 an, publiée vers la fin du mois suivant). Masqués par défaut (`DEFAULT_HIDDEN`).

Calculés par Glaux (`src-tauri/src/store.rs`, à la demande, rien de plus en cache) :
- taux directeur réel = taux de dépôt − inflation sur 1 an (taux réel ex post) ;
- pente 2-10 ans = taux AAA à 10 ans − taux AAA à 2 ans (courbe de la BCE), en points de base ;
- écarts de taux avec l'Allemagne (7 pays), en points de base, affichés sur une seule ligne (« groupe » `spreads` :
  `src/indicators.ts`) pour 3 pays au plus, choisis par l'utilisateur (France, Italie, Espagne par défaut),
  avec leurs courbes superposées en vue détail et à l'export. Couleur selon la place : or, crème, bleu gris.
- Courbe des taux AAA (V3) : jeu `YC`, échantillon `G_N_A` (États notés AAA, les plus proches du sans-risque),
  taux zéro coupon quotidiens de 3 mois à 30 ans (11 séries `yc_*`), groupe « curve » : une ligne (forme de la
  courbe du jour, extrémités 3 mois → 30 ans) ; vue détail et image : courbe du jour (or) et celle d'il y a 1 ou
  5 ans (pointillés), avec la pente 2-10 ans en grand ; préparées par Rust (`get_curve`, `CURVE` dans store.rs)
  et dessinées par `src/curve.ts`.
- À ne pas confondre : « Taux souverain 10 ans » (`yield_10y`) = échantillon `G_N_C`, toutes notations (taux
  moyen de la zone euro, plus élevé que le 10 ans AAA : 3,93 % contre 3,31 % le 24/11/2026).
Quand une nouvelle version suit une série de plus, elle est téléchargée au lancement sans attendre les 6 h.
Téléchargement : 27 séries de la BCE en 9 requêtes (`ecb::downloads`) et 117 d'Eurostat en 13, 4 à la fois
(`PARALLEL_DOWNLOADS`). À la BCE, les séries dont les clés ne diffèrent que par une dimension partent ensemble
(`combined_key` : courbe « …SR_3M+SR_6M+… », taux par pays, crédit). Le portail de la BCE peut mettre de 2 s à plus
d'une minute à répondre : une requête en échec garde les anciennes données, et seules les requêtes en échec sont
reprises toutes les 5 minutes pendant une heure (`retry_only` dans store.rs).

## Eurostat, prévisions et taux annoncé (v0.9)

**Eurostat** (`eurostat.rs`, API publique sans clé, une requête par indicateur : zone euro et 8 pays ensemble) :

| Ligne | Jeu et filtres | Unité |
|---|---|---|
| Inflation (`hicp`), sous-jacente (`core_inflation`), services (`services_inflation`) | `prc_hicp_minr`, `RCH_A`, `TOTAL`, `TOT_X_NRG_FOOD`, `SERV` | % sur 1 an |
| Chômage (`unemployment`) | `une_rt_m`, `SA`, `TOTAL` (15-74 ans), `PC_ACT`, `T` | % de la population active |
| PIB (`gdp_qoq`, `gdp_yoy`) | `namq_10_gdp`, `B1GQ`, `SCA`, `CLV_PCH_PRE` / `CLV_PCH_SM` | % sur 1 trimestre / 1 an |
| Inflation de l'énergie (`energy_inflation`) | `prc_hicp_minr`, `RCH_A`, `NRG` | % sur 1 an |
| Inflation alimentaire (`food_inflation`) | `prc_hicp_minr`, `RCH_A`, `FOOD` (alcool et tabac compris) | % sur 1 an |
| Inflation des biens (`goods_inflation`) | `prc_hicp_minr`, `RCH_A`, `IGD_NNRG` | % sur 1 an |
| Climat économique (`esi`) | `ei_bssi_m_r2`, `BS-ESI-I`, CVS | indice, moyenne longue = 100 |
| Moral des ménages (`consumer_confidence`) | `ei_bssi_m_r2`, `BS-CSMCI-BAL`, CVS | solde d'opinions |
| Production industrielle (`industry`) | `sts_inpr_m`, `B-D`, `CA`, `PCH_SM` | % sur 1 an, volume |
| Ventes au détail (`retail`) | `sts_trtu_m`, `VOL_SLS`, `G47`, `CA`, `PCH_SM` | % sur 1 an, volume |

- Zone euro : `EA` (composition de chaque époque) pour les prix, `EA21` ailleurs. Si un pays rejoint l'euro : changer
  `EA21` dans `eurostat.rs`. La Grèce est `EL` chez Eurostat.
- Seul le climat économique est affiché par défaut ; les autres dans « Indicateurs affichés ».

**Prévisions** (`forecasts.rs`), sous la courbe de l'inflation, de la sous-jacente, du PIB et du chômage de la zone euro :
- « BCE » : projections de l'Eurosystème et de la BCE (jeu `MPD`, éditions de mars, juin, septembre et décembre :
  lettres `W`, `G`, `S`, `A` suivies de l'année), publiées le jour de la décision vers 15 h 45 ;
- « Experts » : enquête trimestrielle auprès des prévisionnistes professionnels (jeu `SPF`, moyenne des réponses) ;
- moyennes annuelles ; flèche si la prévision a été révisée depuis l'édition précédente (détail en infobulle) ;
- demandées une fois par jour au plus, gardées dans `cache.json`.

**Taux annoncé** (`key_rates.rs`) : la BCE décide un jeudi, le taux s'applique le mercredi suivant et la série du
portail ne change que ce jour-là. Dans les 14 jours qui suivent une décision du calendrier, Glaux lit la première ligne
de la page officielle des taux directeurs : « → 2,75 % le 23 déc. » sous le taux en vigueur, alerte dès la décision,
phrase dans la note macro. Si la page change de forme, la ligne est ignorée (rien de faux n'est affiché).

**Actualisation les jours de publication** (`last_release_check` dans `agenda.rs`) : données reprises à 14 h 20, 15 h,
16 h et 17 h 30 un jour de décision, à 11 h 05, 11 h 30 et 12 h 30 un jour d'inflation ou de PIB, sans attendre les 6 h.

**Historique long** (« 10 ans », « Max ») : téléchargé à la demande, pour l'indicateur ouvert seulement, gardé 7 jours
dans `history.json` ; les 5 dernières années viennent toujours des données à jour. États-Unis : depuis 2000 (3 requêtes
au BLS). La courbe des taux reste comparée à 1 ou 5 ans. En longue période, une série quotidienne est allégée (un point
toutes les 2 ou 4 semaines), en gardant toujours son vrai plus haut et son vrai plus bas.

## Agenda (décisions BCE, inflation flash, PIB flash)

Bandeau sous l'en-tête et rappels du jour J. Le bandeau a deux cases : la décision BCE, puis la prochaine
statistique d'Eurostat (inflation, ou PIB quand il sort avant : 4 fois par an ; `bannerEvents` dans `src/agenda.ts`).
PIB flash (v0.7) : estimation rapide d'Eurostat vers 30 jours après la fin du trimestre, à 11 h ; rappel le matin
même, ligne dans la note macro, et alerte quand le nouveau trimestre arrive dans les données
(`new_gdp_alert`, « PIB du 4e trimestre 2026 : +0,3 % », clic : vue détail du PIB).
L'alerte part à l'arrivée des données.
Calendrier en vigueur (`Calendar` dans `src-tauri/src/agenda.rs`) :
- dates intégrées à l'app (jusqu'à janvier 2028) ;
- remplacées par celles du fichier **`agenda.json`** à la racine du dépôt GitHub, lu à chaque actualisation
  (adresse `raw.githubusercontent.com/…/main/agenda.json`), dès qu'il va plus loin ou corrige une date ;
  copie locale `agenda.json` dans le dossier de données de Glaux (hors ligne). Fichier invalide : ignoré.
- **Chaque année** : ajouter les nouvelles dates dans `agenda.json` (trois listes, sources dans le fichier), puis
  `git add agenda.json && git commit -m "Calendrier 2028" && git push` : toutes les apps installées les
  reçoivent, sans nouvelle version. Les dates intégrées, elles, se mettent à jour avec la version suivante
  (constantes `ECB_DECISIONS`, `HICP_FLASH`, `GDP_FLASH` de `agenda.rs`). La liste `gdp_flash` est ignorée par
  les versions d'avant la v0.7.
Cache : `~/Library/Application Support/io.github.hugogodart.glaux/cache.json` (Mac), `%APPDATA%\io.github.hugogodart.glaux\cache.json` (Windows).
Actualisation automatique si les données ont plus de 6 h (vérification toutes les 5 min), ou via ↻ / ⌘R.
Préférences (alertes activées, rappels déjà envoyés, langue, indicateurs affichés) : `prefs.json`, dans le même dossier que le cache ;
analyses de la note macro : `notes.json`, au même endroit.

## États-Unis (v0.8)

Rubrique « États-Unis », masquée par défaut (« Indicateurs affichés » pour l'afficher). Chaque série est comparée à son
équivalent européen, en pointillés, dans la vue détail et l'image exportée (`US_REFERENCE` dans `src/indicators.ts`) :

| Ligne | Source | Comparée à |
|---|---|---|
| Taux de la Fed (`us_policy_rate`) | Réserve fédérale de New York, API publique (`markets.newyorkfed.org`, EFFR) : haut de la fourchette cible, chaque jour ouvré | Taux de dépôt BCE |
| Inflation États-Unis (`us_cpi`) | Bureau of Labor Statistics, API v1 sans inscription (`api.bls.gov`) : indice CPI-U `CUUR0000SA0`, glissement annuel calculé par Glaux | Inflation zone euro (IPCH) |
| Chômage États-Unis (`us_unemployment`) | BLS : `LNS14000000` (16 ans et plus, CVS) | Chômage zone euro (15-74 ans) |
| Taux 10 ans États-Unis (`us_yield_10y`) | BCE, jeu FM : `FM.M.US.USD.4F.BB.US10YT_RR.YLDA` (moyenne mensuelle) | Bund allemand à 10 ans |

- Code : `src-tauri/src/usa.rs` (définitions, requêtes, lecture des réponses) ; même cache que la BCE.
- **Vie privée** : la Fed de New York et le BLS ne sont contactés que si une ligne « États-Unis » est affichée
  (`us_shown`). À l'activation, actualisation immédiate (`set_layout` › `us_missing`).
- **Limite du BLS** (25 requêtes par jour et par adresse sans inscription) : une seule requête pour les deux séries,
  et au plus une demande américaine toutes les 2 h (`US_MIN_INTERVAL`). Échec : anciennes données gardées, rien
  dans le panneau (message dans la console seulement).
- Octobre 2025 : ni CPI ni chômage publiés (budget fédéral voté en retard ; valeur « - » chez le BLS). Le BLS ne
  publie donc pas l'inflation sur 1 an d'octobre 2026 (avis officiel : bls.gov/cpi/notices/2026/12m-changes-202610.htm) ;
  Glaux non plus (pas d'estimation) : septembre 2026 reste la dernière inflation américaine jusqu'à celle de novembre.
- Comparaisons (États-Unis et pays) : les deux courbes ont la même fenêtre, celle de la donnée la plus récente des deux
  (`comparisonEnd` dans `main.ts`, paramètre `until` de `get_history`) ; quand leurs derniers mois diffèrent, la
  légende les indique (« États-Unis 5,04 % nov. · Allemagne 3,42 % oct. »).
- Décalages de publication normaux (les chiffres d'un mois sortent quelques semaines plus tard, à des dates qui
  diffèrent selon la source) : le 1er décembre 2026, le taux à 10 ans US de novembre était publié, pas encore celui
  de l'Allemagne ; le chômage de la zone euro en était à septembre.
- Export Excel : taux de la Fed dans « Quotidien », les trois autres dans « Mensuel » ; source décrite dans « Sources ».
- Vérifier les vrais téléchargements : `cd src-tauri && cargo test -- --ignored` (BCE, Eurostat, prévisions, États-Unis).

## Fenêtre de Glaux (v1.0, refaite en v2.0)

Vraie fenêtre (Dock et ⌘⇥ sur Mac tant qu'elle est ouverte), créée à la demande et détruite à la fermeture. Ouverture :
icône en damier du panneau, ⌘D / Ctrl+D, ou menu de l'icône. Page `desk.html`, code `src/desk.ts`, styles
`src/desk.css`, exports `src/desk-export.ts`. Un écran à la fois, choisi à gauche ou par ⌘1 à ⌘9 puis ⌘0, dans l'ordre du menu, et ⌘T pour remonter le
temps (`TABS`, `MENU`, `NUMBERED` dans desk.ts). Trois groupes : suivre, comparer, simuler. Le pays choisi vaut pour tous
les écrans (`src/place.ts`) ; taille de la fenêtre dans prefs.json (`deskSize`).

**Style (v2.0)** : interface en noir, blanc et gris, couleur réservée aux données ; version sombre ou claire
(`src/theme.ts`, même choix pour le panneau). Couleurs dans `src/styles.css`, et en dur pour les images dans
`src/chart.ts` (`COLORS`) : garder les deux identiques. Police Archivo, livrée avec l'app (`src/fonts`, licence OFL).

**Aujourd'hui** (`get_today`, `today.rs`, `src/desk-today.ts`) : place de 8 indicateurs (12 sur demande) dans leurs 10 dernières années,
et chiffres inhabituels de tous les pays (5 % les plus hauts ou les plus bas, jamais vus depuis 2 ans au moins).

**Actualités** (`get_press`, `press.rs`, `src/desk-press.ts`) : 5 flux publics (BCE : communiqués et statistiques ;
Eurostat ; Insee ; Fed), relus au plus toutes les demi-heures, 60 jours gardés. Thème selon les mots du titre. Un clic
passe par `open_article`, qui n'ouvre que le lien d'une actualité reçue.

**Calendrier et surprises** (`get_outlook`, `projections.rs`, `src/desk-calendar.ts`) : projections trimestrielles de la
BCE. Éditions de décembre 2025 à décembre 2026 dans `src-tauri/projections.json` ; les suivantes sont lues sur le site de
la BCE (page des projections, puis son fichier Excel). Attendu d'un mois : 3 × la moyenne du trimestre, moins les mois
connus, divisé par les mois qui manquent.

**Fiche d'une publication** (`src/desk-brief.ts`, calculs `src/brief.ts`, textes `src/i18n-brief.ts`, graphique `src/dots.ts`) :
un clic sur une publication du calendrier, sur un point des graphiques ou sur « À venir » dans Aujourd'hui. Inflation, PIB et
décisions de la BCE ; avant (attendu, écart habituel, seuil sur 1 mois) et après (surprise, part de chaque composante, ma
prévision). Aucune donnée nouvelle : tout vient des écrans existants. Image : `renderBriefImage`.

**Banques centrales** (`get_banks`, `central_banks.rs`, `src/desk-banks.ts`) : taux directeurs de 15 banques centrales, dans
le fichier public de la BRI (`WS_CBPOL_csv_col.zip`, 285 Ko, relu deux fois par jour au plus) ; la BCE vient du taux de dépôt
de Glaux, car la BRI change de taux pour elle en septembre 2024. Fed : la BRI donne le milieu de la fourchette, Glaux ajoute
0,125 pour montrer la borne haute, comme ailleurs. Un aller-retour d'une semaine au plus est une erreur de saisie : retiré.
Réactions aux décisions de la BCE : écart des taux AAA à 2 et 10 ans (déjà dans le cache) entre la veille et le jour J.
Réunions : `MEETINGS`, puis celles d'`agenda.json`. Elles commencent le 21 juillet 2022, quand l'annonce passe à 14 h 15.

**Dette publique** (`get_debt`, `debt.rs`, `src/debt.ts`, `src/desk-debt.ts`) : 5 requêtes à Eurostat (dette, solde, intérêts, PIB
en valeur) et 3 à la BCE (taux des nouveaux emprunts à plus d'un an, durée moyenne de la dette), une fois par jour au plus.
Tout est calculé sur 4 trimestres. La projection et ses contrôles sont décrits en tête de `src/debt.ts`. Si la BCE ne répond
pas, les taux et durées écrits dans `KNOWN` (`debt.rs`) servent : les relire une fois par an.

**Carte d'Europe** (`get_europe` et `get_timeline`, `src/desk-europe.ts`) : 27 pays depuis 2001. `timeline.rs` donne 25 ans
(inflation, chômage, PIB, taux à 10 ans, dette) ; `europe.rs`, 10 ans en attendant, et le solde public ; deux fois par jour au
plus. Repères Lehman, Covid… : `src/events.ts`. Contours : `src/europe-shapes.json`, tirés de Natural Earth (domaine public).

**Simulateur d'inflation** (`get_components`, `components.rs`, `src/inflation.ts`, `src/desk-simulator.ts`) : la formule et ses
contrôles sont décrits en tête de `src/inflation.ts`.

**Comprendre** (⌘F ; `src/desk-help.ts`, `src/help-topics.ts`) : volet de 35 explications écrites, en français et en anglais,
d'abord celles de l'écran affiché, avec une recherche par mots. Aucune requête, aucune IA. Elles résument la page Méthodologie.

**Remonter le temps** (deux vues : épisodes proches, prévisions de la BCE ; `get_timeline`, `timeline.rs`, `src/timeline.ts`, `src/desk-time.ts`) : 6 requêtes à Eurostat (27 pays
depuis 2000, taux à 10 ans de la zone euro depuis 1999), deux fois par jour au plus. Les autres séries viennent de `get_history`.
Prévisions passées de la BCE : `src/past-projections.json` (décembre 2000 à décembre 2026, en dixièmes de point) ; les éditions
suivantes sont demandées à la BCE par `timeline.rs`. Méthode des épisodes proches en tête de `src/timeline.ts`.

Ces sept jeux de données ont chacun leur fichier (`press`, `banks`, `debt`, `europe`, `components`, `timeline` et `projections.json`), à
part du cache principal (`desk_data.rs`) : rien n'est demandé tant que l'écran n'est pas ouvert.

**Zone euro et pays**, premier affichage : tableau de conjoncture (`get_map`, `conjuncture.rs`) : une ligne par indicateur (19 pour la zone euro, 14 pour un pays), 13 mois.
- Couleur = **rang centile** de la valeur sur les 10 dernières années de l'indicateur (part des valeurs plus basses,
  les égales pour moitié). 5 classes : moins de 10 %, moins de 25 %, la moitié du milieu, plus de 75 %, plus de 90 %.
- Pourquoi un rang et pas un écart à la moyenne : les trimestres du Covid (−11 %, +12 %) gonflent tellement l'écart
  type du PIB que toutes les autres cases paraîtraient neutres. Aucun jugement « bon / mauvais ».
- Dernière colonne : le mois le plus récent publié par une série mensuelle. Séries quotidiennes ramenées au mois :
  moyenne (taux à 10 ans, pente) ou niveau en vigueur en fin de mois (taux de dépôt). Trimestre étalé sur ses 3 mois.
- Référence de 10 ans : historiques longs de `history.json`, téléchargés à l'ouverture s'ils manquent ou ont plus d'une
  semaine (Eurostat puis BCE). En attendant : les 5 ans du cache, « couleurs provisoires » dans la légende.
  Moins de 2 ans de données : pas de couleur.
- Clic sur une ligne (ou ↑ ↓) : sa courbe dessous, zone euro en pointillés pour un pays.

**Zone euro et pays**, deuxième affichage : fiche (`get_sheet`) : l'essentiel en phrases (faits datés), tableau, quatre courbes sur 5 ans. Toutes les
comparaisons portent sur **la même période** : le chômage français d'octobre est comparé à celui de la zone euro
d'octobre, même si novembre est déjà publié. Rang : 1 = valeur la plus élevée, 5 pays au moins. « Enregistrer le PDF » :
page A4 (`save_sheet`), dans Images › Glaux.
« Comparer à » (v1.1) : la zone euro par défaut, ou un autre pays. Change la colonne de comparaison, les pointillés et
l'écart de taux (« spread_fr_it », calculé à la demande : `country_pair` dans store.rs). Sans choix, l'écart se mesure
avec l'Allemagne, référence des marchés.

**Mes prévisions** (`get_journal`, `add_forecast`, `remove_forecast` ; `journal.rs`, `src/desk-journal.ts`) :
prévisions datées de l'utilisateur, dans `journal.json` (dossier de données ; à sauvegarder, elles ne se retéléchargent pas).
Seulement une période pas encore publiée, avec des données de moins de 24 h ; supprimable le jour même. Résultat : premier
chiffre reçu, noté à chaque actualisation. Point de comparaison : dernier chiffre connu ce jour-là. Absent de la démo web.

**Règle de Taylor** (⌘9 ; `get_taylor`, `taylor.rs`, `src/desk-taylor.ts`) : Rust aligne les chiffres mois par mois, le
calcul se fait dans l'interface (hypothèses réglables, retenues dans `localStorage`). Chômage d'équilibre : tableau
`NATURAL` de `taylor.rs`, **à mettre à jour en mai et en novembre** (Commission européenne, AMECO, `ZNAWRU`, zone EA21).
Copie lisible : https://api.db.nomics.world/v22/series/AMECO/ZNAWRU/EA21.1.0.0.0.ZNAWRU?observations=1

**Sorti récemment**, dans le calendrier (`get_news`, `news.json`, 60 jours) : à chaque actualisation, comparaison des données reçues à celles du
cache : nouvelle période, révision visible à une décimale, taux de dépôt décidé, nouvelles projections. Les séries
quotidiennes de marché n'y figurent pas.

## Image exportée

Vue détail : choix du format (retenu d'une fois sur l'autre), « Copier » (⌘C) et « Enregistrer » (⌘E).
- Portrait 1080 × 1350 (LinkedIn, Instagram), paysage 1200 × 675 (LinkedIn, X), story 1080 × 1920 (TikTok, Reels).
  La story garde l'essentiel hors des zones couvertes par l'interface des applications (haut et bas de l'écran).
- Chaque format est une table de positions dans `src/export.ts` (`LAYOUTS`) ; le dessin est commun.
- Enregistrement : `Images/Glaux/Glaux_{indicateur}_{format}_{date}.png` (nom construit côté Rust à partir de
  valeurs connues). Copie : module presse-papiers de Tauri (`copy_png` dans `main.rs`).

## Carrousel LinkedIn (PDF)

Menu des formats › « Carrousel PDF », puis « Enregistrer » (⌘E) : un PDF prêt à joindre à un post LinkedIn
(« Ajouter un document » : chaque page devient une diapositive).
- Pages 4:5 (1080 × 1350) : couverture « La zone euro en chiffres » (mois, 4 chiffres clés de la zone euro :
  taux de dépôt, inflation, chômage, taux 10 ans), une page par indicateur affiché dans le panneau (dans son
  ordre, avec le pays, les pays des groupes et la période choisis), page « Sources et méthode » (date du
  téléchargement, calculs de Glaux, avertissement « pas un conseil en investissement »).
- L'interface dessine les pages en JPEG (`renderCarouselCover`, `buildImage`, `renderCarouselEnd`) ; Rust les
  assemble en PDF sans bibliothèque (`src-tauri/src/pdf.rs` : une image par page, 810 × 1012,5 points) et
  l'enregistre dans `Images/Glaux/Glaux_carrousel_{date}.pdf` (commande `save_carousel`). Pas de « Copier ».
- Environ 2 Mo pour 13 pages (LinkedIn accepte jusqu'à 300 pages et 100 Mo).

## Note macro mensuelle

Icône « document » dans l'en-tête (ou ⌘N) : écran « Note macro · {mois} ». ⌘E enregistre le PDF, Échap revient à la liste.
- Faits du mois écrits par Rust (`src-tauri/src/note.rs`, `note::build`), uniquement à partir du cache (séries BCE et
  calculs de Glaux) : phrases toutes faites FR/EN, sans interprétation. Chaque chiffre est daté (mois de référence
  différents : inflation d'octobre, chômage de septembre…) ; une donnée absente supprime sa phrase.
- 4 rubriques : Prix (inflation totale, sous-jacente, services, écart entre pays, prochaine inflation flash) ;
  Taux et politique monétaire (taux de dépôt, €STR, taux directeur réel, pente 2-10 ans, prochaine décision BCE) ;
  Croissance, emploi et crédit (PIB sur 1 trimestre et sur 1 an, écart entre pays, chômage, M3, crédit) ;
  Marchés (taux souverain 10 ans, écarts avec l'Allemagne des 7 pays, écart France, EUR/USD).
- Règles : variation sur un mois comparée à la précision affichée (« stable » si les deux valeurs s'affichent pareil) ;
  « plus haut / plus bas niveau depuis … » si la valeur n'avait pas été atteinte depuis au moins 12 mois ; taux de
  dépôt « relevé / abaissé » seulement si le palier date de moins de 60 jours.
- « Mon analyse » : texte libre, enregistré 0,6 s après la frappe dans `notes.json` (dossier de données, une entrée par
  mois « 2026-12 », 5 000 caractères au plus), commandes `get_note` et `set_note_analysis`.
- « Copier le texte » (`copy_note`) : le post LinkedIn (titre, analyse, chiffres par rubrique, sources), compteur
  sur 3 000 caractères.
- « Enregistrer le PDF » (`save_note`) : pages 4:5 dessinées par `src/export.ts` (couverture, analyse, une page par
  rubrique avec chiffre vedette, page « Sources et méthode » du carrousel), PDF assemblé par Rust dans
  `Images/Glaux/Glaux_note_macro_{date}.pdf`. Texte de 32 à 28 px selon la place ; au-delà, page « (suite) » (plus petit serait illisible sur un téléphone).

## Export Excel

Icône « tableau » dans l'en-tête (à côté de ↻) : toutes les séries dans `Documents/Glaux/Glaux_donnees_{date}.xlsx`,
construit côté Rust à partir du cache (`src-tauri/src/excel.rs`, crate `rust_xlsxwriter`), sans réseau.
- « Quotidien » : taux de dépôt (valeur en vigueur reportée sur chaque date), €STR, taux 10 ans, EUR/USD, pente (pb).
- « Mensuel » : inflation (totale, sous-jacente, services), chômage, M3, crédit, taux réel, taux 10 ans des 8 pays,
  écarts avec l'Allemagne des 7 pays (pb), quel que soit l'affichage choisi dans le panneau.
- « Par pays » : inflation (totale, sous-jacente, services) et chômage des 8 pays (32 colonnes).
- « Eurostat » (v0.9) : détail de l'inflation, climat économique, moral des ménages, industrie et ventes au détail,
  zone euro puis 8 pays (63 colonnes).
- « Prévisions » (v0.9) : projections de la BCE et enquête auprès des prévisionnistes, édition précédente et révision.
- « Trimestriel » : croissance du PIB sur 1 trimestre et sur 1 an, zone euro puis 8 pays (18 colonnes) ; dates en
  texte « 2026-T3 » (une date Excel afficherait le premier mois du trimestre).
- « Courbe des taux » : taux quotidiens de chaque échéance, de 3 mois à 30 ans.
- « Sources » : clé BCE ou calcul de chaque colonne, unité, date du dernier téléchargement.
Vraies dates Excel, formats de nombre par unité, en-tête figé, filtres ; titres dans la langue de Glaux.

## Indicateurs affichés

Icône « réglages » dans l'en-tête (ou ⌘,) : écran « Indicateurs affichés ».
- Clic sur une ligne (ou Espace) : l'afficher ou la masquer. Le dernier indicateur affiché ne se masque pas.
- Quatre rubriques, dans cet ordre (`Section` dans `store.rs`) : « Zone euro » (taux de la BCE, €STR, taux
  souverain 10 ans, courbe AAA, EUR/USD, M3, crédit), « Zone euro ou par pays » (inflation, sous-jacente,
  services, biens, alimentation, énergie, PIB, climat économique, moral des ménages, industrie, ventes au détail,
  chômage, taux 10 ans par pays ; ordre : `COUNTRY_ORDER`), « Calculés par Glaux », « États-Unis ».
- Glisser une ligne (ou ↑ ↓ au clavier) : changer l'ordre, à l'intérieur de sa rubrique. Les séries de la BCE
  restent avant les indicateurs calculés par Glaux, pour ne pas mélanger données officielles et calculs.
- 10 lignes affichées par défaut (9 depuis la v0.6, puis le climat économique en v0.9 : taux de dépôt, taux souverain 10 ans, courbe AAA, EUR/USD,
  inflation, chômage, PIB sur 1 trimestre, taux réel, écarts de taux) : le panneau tient sans défiler.
- Lignes masquées par défaut (`DEFAULT_HIDDEN` dans `store.rs`) : prefs.json ne retient que l'écart avec
  l'affichage par défaut (`hidden` : lignes habituelles masquées ; `shown` : lignes masquées par défaut affichées).
- Taux par pays et écarts de taux : pastilles des pays sous la ligne (3 au plus, au moins 1) ; enregistrées
  dans `yields` et `spreads` (`CHOOSABLE` dans `store.rs`, commande `set_selection`).
- « Par défaut » (`reset_layout`) : ordre d'origine, lignes habituelles, pays par défaut, zone euro partout.
- Enregistré dans `prefs.json` (`order`, `hidden`, `shown`, `yields`, `spreads`) par Rust (`store.rs`, `set_layout`, `set_selection`). Une ligne ajoutée par
  une future version se place en fin de sa section ; un identifiant inconnu est ignoré.
- Les alertes, l'agenda et l'export Excel ne dépendent pas de ce choix.

Hauteur du panneau : calculée par l'interface d'après son contenu (`fitPanel` dans `src/main.ts`), appliquée
par Rust (`resize_panel` dans `main.rs`), qui replace le panneau contre l'icône. Liste : juste la place des
lignes affichées ; vue détail : même hauteur que la liste, 560 points au minimum pour la courbe ; jamais plus
grand que la zone utile de l'écran, sans la barre des menus ni le Dock / la barre des tâches (`work_area`) ;
la liste défile alors. Le panneau se déplace en le faisant glisser par son en-tête (`data-tauri-drag-region`,
permission `core:window:allow-start-dragging`) ; il revient contre l'icône à la prochaine ouverture.

Panneau agrandi (bouton à droite de ↻, retenu d'une fois sur l'autre) : 1040 × 820 points (moins si la zone
utile de l'écran est plus petite), liste à gauche et vue détail à droite (le premier indicateur s'ouvre d'office ; ↑ ↓ pour
passer d'un indicateur à l'autre) ; « Indicateurs affichés » s'ouvre aussi à droite. Mise en page : grille
`.panel.is-large` dans `src/styles.css`.

## Langue

Français ou anglais. Par défaut : la langue du système (français si le Mac/PC est en français, anglais sinon).
Bouton « English / Français » en bas du panneau ; le choix est enregistré.
- Interface, formats (`2,50 %` / `2.50%`, `pb` / `bp`), image exportée : `src/i18n.ts` et `src/indicators.ts`.
  Les deux dictionnaires ont le même type : un texte oublié d'un côté empêche la compilation.
- Notifications et menu de l'icône : `src-tauri/src/i18n.rs`, `alerts.rs`, `agenda.rs`.
- Les détails techniques d'erreur (au survol du statut, pour le débogage) restent en français.

## Notifications

Changement du taux de dépôt, nouvelle inflation publiée, nouveau trimestre de PIB, rappel le matin d'une décision
BCE, d'une inflation flash ou d'un PIB flash.
Bouton « Alertes : oui/non » en bas du panneau (« Alertes : bloquées » si macOS les refuse, raison au survol).

- **Mac** : système natif d'Apple (`src-tauri/src/macos_notify.rs`, UNUserNotificationCenter). Le module de Tauri
  passe par une API dépréciée depuis macOS 11 qui ne délivre plus rien sur les macOS récents.
  Fonctionne dans l'app compilée (Glaux.app, signée « ad hoc ») ; en mode développement, repli sur `osascript`
  (notification au nom de « Éditeur de script »).
- **Clic sur une notification (Mac, app compilée)** : le panneau s'ouvre sur l'indicateur concerné (taux de dépôt,
  inflation ou PIB). L'indicateur voyage dans l'identifiant de la notification (« glaux-hicp-3 ») ; un délégué
  (`NotificationDelegate`) le transmet à Rust, qui le garde (`take_pending_open`) et prévient l'interface
  (événement `open-indicator`) : ça marche aussi quand le clic relance Glaux.
- **Windows / Linux** : module de notifications de Tauri.

## Mises à jour automatiques

Module « updater » de Tauri (`src-tauri/src/updates.rs`). Glaux vérifie au lancement, toutes les 6 h et au réveil
de l'ordinateur (si la dernière vérification date d'au moins 1 h) le fichier `latest.json` de la dernière version
publiée sur GitHub. Le réveil se repère à l'heure réelle : le fil d'arrière-plan tourne toutes les 5 min, un écart
bien plus grand entre deux tours signale une mise en veille. Si une version plus récente existe,
« Installer la vX.Y.Z » remplace le statut en bas du panneau ; un clic télécharge, vérifie la signature,
installe et relance. Rien ne s'installe sans clic. Pas de vérification en mode développement.

- Adresse et clé publique : `src-tauri/tauri.conf.json` › `plugins.updater` (écrites par `premiere-mise-en-ligne.command`).
- Clé privée : `~/.tauri/glaux.key` sur le Mac (+ mot de passe), copiée dans les secrets du dépôt GitHub.
  **À sauvegarder** : sans elle, plus aucune mise à jour ne peut être publiée.
- `requireSignedVersion` activé : une version signée ne peut pas être resservie sous un autre numéro.

## Publier une version

Sur GitHub (dépôt public, compilation gratuite) : `.github/workflows/release.yml` compile Mac (app universelle :
puce Apple et Intel dans un seul DMG, `--target universal-apple-darwin`) et Windows à chaque étiquette `vX.Y.Z`, et prépare un **brouillon** de version avec les installeurs et `latest.json`.
Les utilisateurs ne voient rien tant que le brouillon n'est pas publié.

```bash
cd chemin/vers/Glaux
bash premiere-mise-en-ligne.command   # une seule fois : GitHub, clé de signature, dépôt, secrets
bash publier.command                  # ensuite, à chaque version
```

Puis : onglet Releases du dépôt › brouillon › vérifier › « Publish release ».
`.github/workflows/tests.yml` lance les tests (Mac + Windows) à chaque envoi.

Identifiant et éditeur (v0.6.1) : `io.github.hugogodart.glaux` et « Hugo Godart » (`tauri.conf.json`). L'identifiant
nomme les dossiers de données et sert aux notifications : ne plus le changer (sinon préférences, cache et analyses
des notes repartent de zéro, et il faut redonner l'identifiant aux raccourcis Windows, comme le fait
`windows/installer-hooks.nsh`). L'éditeur nomme aussi la clé de registre de l'installeur Windows.
Signature Mac : « ad hoc » (`signingIdentity: "-"` dans `tauri.conf.json`) ; premier lancement expliqué dans
`README.md`. Signature Developer ID et notarisation : secrets `APPLE_*` à ajouter dans `release.yml`
(voir la documentation de tauri-action).
Version de l'app : `package.json` (une seule source ; `publier.command` l'augmente avec `npm version`).

## Page de téléchargement (GitHub Pages)

`https://hugogodart.github.io/glaux/` : page de présentation pour les visiteurs qui ne connaissent pas GitHub
(lien à envoyer en message privé, à mettre dans le profil LinkedIn). Fichiers dans **`docs/`** : `index.html`
(page unique, FR/EN selon le navigateur, styles et script inclus, sans police externe ni mesure d'audience),
`icon.png`, `favicon.png`, les images du README, `.nojekyll` (page servie telle quelle).
- Le bouton principal propose le fichier du système du visiteur (Mac : `…_universal.dmg`, Windows :
  `…_x64-setup.exe`) ; sur téléphone, les deux fichiers et un message « à installer sur ordinateur ».
- Liens et numéro de version lus par le navigateur du visiteur dans l'API GitHub (pour chaque
  système, la dernière version publiée qui a son fichier) ; sans réponse (limite de 60 requêtes par heure et par adresse), les liens mènent à la page Releases.
- Rien à faire à chaque version : la page suit la dernière version publiée. Modifier un texte : éditer
  `docs/index.html` (blocs `data-lang="fr"` et `data-lang="en"`), commit, push ; en ligne en une minute.
- `methodologie.html` : séries et liens vers les sources, calculs, carte, comparaisons, limites. À mettre à jour en même
  temps qu'une série (`ecb.rs`, `eurostat.rs`, `usa.rs`) ou un calcul (`data.rs`, `conjuncture.rs`).
- Activation (une fois) : GitHub › dépôt › Settings › Pages › Build and deployment › Source « Deploy from a
  branch » › branche `main`, dossier `/docs` › Save.

## Démo web

`https://hugogodart.github.io/glaux/demo/` : la vraie fenêtre « Conjoncture » dans un navigateur, sans installation.
- **Mettre à jour** : `bash demo.command` (proposé par `publier.command`). Les chiffres viennent du Glaux de ce Mac :
  `cargo run -- --demo <données> <fichier>` (`src-tauri/src/demo.rs`, absent de l'app publiée) écrit
  `docs/demo/donnees.json` avec les mêmes calculs que l'app ; `vite.demo.config.ts` construit la page.
- **Même code que l'app** : `desk.html` et `src/desk.ts`. `src/demo/` remplace Tauri (`core.ts`, `event.ts`), ajoute le
  bandeau daté et la mise en page des téléphones (`demo.css`). Un changement de la fenêtre profite donc à la démo.
- Chiffres figés au jour de l'export, écrit dans le bandeau. À rafraîchir au moins une fois par mois.
- `docs/demo/` est un résultat : ne pas le modifier à la main.

## Entretien : les gestes à connaître

| Quand | Quoi | Comment |
|---|---|---|
| Chaque année (décembre) | Dates de l'agenda | Compléter les trois listes d'`agenda.json` (sources en tête du fichier), puis `git add agenda.json && git commit -m "Calendrier 2028" && git push`. Le test « Tests » de GitHub vérifie le fichier ; pas de nouvelle version. |
| Chaque mois (après l'inflation) | Démo web | `bash demo.command`, puis `git add docs/demo && git commit -m "Démo à jour" && git push` |
| Avant chaque version | Vérifications | `cd src-tauri && cargo test && cd .. && npx tsc --noEmit && npm run tauri dev`, puis `bash publier.command` (1 = correctif, 2 = nouveautés, 3 = version majeure). `suivre.command` prend la suite : il relance la partie Mac si besoin et annonce quand les 6 fichiers sont là. |
| Tous les 2-3 mois | Failles connues | `npm audit` et `cd src-tauri && cargo audit`. En cas de faille : `cargo update -p <paquet>` ou `npm update <paquet>`, vérifications ci-dessus, puis version corrective. |
| Un indicateur reste vide (« — ») | Série de la BCE modifiée | `cd src-tauri && cargo test -- --ignored` télécharge toutes les séries et nomme celle qui manque. Chercher sa nouvelle clé sur data.ecb.europa.eu, la remplacer dans `SERIES` (`ecb.rs`), vérifier l'intitulé officiel. |
| Compilation GitHub en rouge | Lire l'erreur | Onglet Actions › étape en rouge. Machines Mac indisponibles : `bash suivre.command` relance (20 essais). Rien n'est publié tant que le brouillon n'est pas validé. |
| Toujours | Clé de signature | `~/.tauri/glaux.key` et son mot de passe, sauvegardés hors de l'ordinateur : sans eux, plus aucune mise à jour possible pour les apps installées. |
| Jamais | — | Changer l'identifiant ou l'éditeur (`tauri.conf.json`), mettre une clé ou un mot de passe dans le dépôt, publier sans les vérifications. |

## Sécurité

Audit du 28/11/2026 (code, configuration, dépendances, chaîne de publication).
- Interface : CSP stricte dans `tauri.conf.json` (aucun script ni contenu extérieur, pas d'`innerHTML`). Permissions
  minimales dans `capabilities/default.json` : écouter les événements, masquer le panneau, le déplacer. Tout le
  reste passe par les commandes de `main.rs`, qui vérifient leurs entrées (PNG et JPEG reconnus par leur signature,
  noms de fichiers construits à partir de valeurs connues, mois de la note au format « AAAA-MM », texte limité).
- Réseau : HTTPS uniquement, vers la BCE, Eurostat et GitHub (`agenda.json` validé : dates, ordre, nombre ; fichier invalide
  ignoré), délai maximal de 45 s (90 s pour un historique long) ; vers la Fed de New York et le BLS seulement si la rubrique « États-Unis » est
  affichée (réponses JSON lues par des structures typées, valeurs non numériques ignorées). Aucune donnée
  personnelle envoyée.
- Mises à jour : signées (minisign), vérifiées avant installation, jamais sans clic (`requireSignedVersion`).
- Publication (`.github/workflows/`) : actions figées sur une empreinte SHA, jeton GitHub non conservé sur le disque
  (`persist-credentials: false`), droits en lecture seule sauf la création de la version, secrets de signature
  donnés à la seule étape tauri-action. Pour mettre une action à jour : remplacer l'empreinte et le commentaire.
- Dépendances : `npm audit` et `cargo audit` (installer avec `cargo install cargo-audit`) sans faille connue le
  28/11/2026 ; avertissements « non maintenu » (chrono, bibliothèques Linux de Tauri) à surveiller.
- À protéger côté compte : double authentification GitHub, règle qui réserve les étiquettes `v*` au propriétaire,
  sauvegarde de `~/.tauri/glaux.key` et de son mot de passe hors de l'ordinateur.

## Structure

| Fichier | Rôle |
|---|---|
| `src-tauri/src/main.rs` | Icône de la barre des menus, panneau (position, hauteur), commandes appelées par l'interface, fil d'actualisation |
| `src-tauri/src/ecb.rs` | Définition des 27 séries BCE, requêtes groupées (9), lecture du CSV |
| `src-tauri/src/data.rs` | Observations, fréquences, dernière valeur, variation, mini-courbe, historique |
| `src-tauri/src/agenda.rs` | Calendrier des décisions BCE et des inflations flash (dates intégrées + `agenda.json` publié) et rappels du jour J |
| `agenda.json` | Calendrier publié, lu par les apps installées (**à compléter chaque année**) |
| `src-tauri/src/macos_notify.rs` | Notifications Mac (UNUserNotificationCenter, repli osascript en mode dev) |
| `src-tauri/src/alerts.rs` | Textes des notifications : changement de taux BCE, nouvelle inflation |
| `src-tauri/src/i18n.rs` | Langue (système ou choix), noms des mois et nombres en FR / EN |
| `src-tauri/src/eurostat.rs` | Séries d'Eurostat (v0.9), requêtes et lecture du JSON-stat |
| `src-tauri/src/forecasts.rs` | Prévisions : projections de la BCE, enquête auprès des prévisionnistes (v0.9) |
| `src-tauri/src/key_rates.rs` | Taux de dépôt annoncé, avant son entrée en vigueur (v0.9) |
| `src-tauri/src/usa.rs` | Données américaines (v0.8) : Fed de New York, Bureau of Labor Statistics |
| `src-tauri/src/excel.rs` | Export Excel des historiques (feuilles quotidienne, mensuelle, par pays, courbe des taux, sources) |
| `src-tauri/src/journal.rs` · `src/desk-journal.ts` | Journal de prévisions : règles, résultat, bilan · onglet « Mes prévisions » |
| `src-tauri/src/taylor.rs` · `src/desk-taylor.ts` | Règle de Taylor : chiffres mensuels · calcul, réglages, courbe |
| `src-tauri/src/conjuncture.rs` | Fenêtre « Conjoncture » : carte (rangs sur 10 ans), fiche pays, nouveautés et révisions |
| `src-tauri/src/demo.rs` · `src/demo/` · `vite.demo.config.ts` · `demo.command` | Démo web : export des données, remplacement de Tauri, construction |
| `src-tauri/src/pdf.rs` | Carrousel LinkedIn et note macro : PDF minimal, une image JPEG par page |
| `src-tauri/src/note.rs` | Note macro mensuelle : faits du mois en phrases FR/EN, texte du post LinkedIn |
| `src-tauri/src/updates.rs` | Mises à jour automatiques : vérification au lancement, toutes les 6 h et au réveil, installation au clic |
| `src-tauri/src/store.rs` | Cache local (lecture, écriture, actualisation), indicateurs calculés à la demande (taux réel, pente, écarts), rubriques, préférences (lignes affichées, ordre, pays) ; analyses de la note macro (`notes.json`) |
| `src-tauri/tauri.conf.json` | Fenêtre, identifiant (`io.github.hugogodart.glaux`) et éditeur (« Hugo Godart ») de l'app, icônes, sécurité, mises à jour |
| `src-tauri/windows/installer-hooks.nsh` | Crochet de l'installeur Windows : identifiant actuel redonné aux raccourcis (notifications) |
| `src-tauri/tauri.release.conf.json` | En plus pour les versions publiées : DMG, installeur Windows, fichiers de mise à jour |
| `.github/workflows/` | GitHub Actions : tests à chaque envoi, compilation et brouillon de version à chaque étiquette |
| `premiere-mise-en-ligne.command`, `publier.command`, `suivre.command` | Mise en ligne (une fois), publication d'une version, suivi de la compilation |
| `README.md` | Page publique du dépôt (anglais + résumé en français) : installation, confidentialité |
| `src-tauri/capabilities/default.json` | Ce que l'interface a le droit de demander au cœur Rust |
| `src-tauri/Info.plist` | Mac : pas d'icône dans le Dock |
| `src-tauri/icons/` | Icônes générées depuis `app-icon.png` (`npm run tauri icon app-icon.png`) |
| `index.html`, `src/styles.css` | Structure et style du panneau (liste, vue détail, indicateurs affichés) |
| `src/main.ts` | Interface : liste, vue détail, indicateurs affichés (glisser, interrupteurs), hauteur du panneau, boutons, raccourcis |
| `src/chart.ts` | Courbes sans bibliothèque : mini-courbes, courbe de la vue détail, courbe de l'image |
| `src/curve.ts` | Courbe des taux : écart 10 ans − 2 ans, courbes à comparer, échéances de l'axe |
| `desk.html` · `src/desk.ts` · `src/desk.css` · `src/desk-export.ts` | Fenêtre « Conjoncture » : page, affichage, styles, image de la carte et fiche A4 |
| `src/export.ts` | Image exportée : portrait 1080 × 1350, paysage 1200 × 675, story 1080 × 1920 (une table de positions par format), enregistrée dans Images › Glaux ou copiée ; pages du carrousel (couverture, sources) |
| `src/agenda.ts` | Bandeau d'agenda : compte à rebours (les dates viennent de Rust) |
| `src/note.ts` | Écran « Note macro » : analyse enregistrée, copie du post, PDF |
| `src/welcome.ts` | Écran d'accueil du premier lancement : où vit Glaux, raccourci, icônes, démarrage auto, alertes |
| `src/indicators.ts` | Nom, précision et textes d'explication de chaque indicateur (FR / EN) |
| `src/i18n.ts` | Tous les textes de l'interface, en français et en anglais |
| `src/format.ts`, `src/tooltip.ts`, `src/types.ts` | Mise en forme des nombres et dates, infobulle maison, types des données |

## Feuille de route

1. Socle : icône + panneau
2. Données BCE + cache local
3. Mini-courbes sur 1 an
4. Vue détail (courbe 5 ans) + export PNG
5. Indicateurs calculés : taux réel, pente des taux
6. Agenda : prochaine décision BCE, prochaine inflation
7. Notifications
8. FR/EN, mises à jour automatiques, Windows, version publiée (v0.1.0)
9. V2 : écarts de taux par pays, formats d'image + copier, export Excel, choix et ordre des indicateurs (v0.2.0)
10. V3 : plus de données BCE, courbe des taux AAA, panneau agrandi, rubriques et indicateurs par pays (v0.3.0),
    carrousel LinkedIn, fiabilité (DMG universel, calendrier publié, clic sur notification, mises à jour
    toutes les 6 h, actualisation 2,5 fois plus rapide) (v0.4.0)
11. Note macro mensuelle (faits du mois, analyse, post LinkedIn, PDF 4:5) et PIB par pays (première série
    trimestrielle : zone euro à 21 + 8 pays) (v0.5.0)
12. Premier contact sans friction : écran d'accueil, ouverture au démarrage, raccourci ⌃⌥G / Ctrl+Alt+G,
    une seule instance, 9 lignes par défaut, PIB « sur 1 an » (v0.6.0)
13. Nouvelle identité : identifiant `io.github.hugogodart.glaux`, éditeur et copyright « Hugo Godart »
    (liste des applications de Windows, Lire les informations sur Mac) (v0.6.1)
14. PIB flash : date de l'estimation rapide d'Eurostat dans l'agenda et la note macro, rappel du jour J,
    alerte au nouveau trimestre ; guide d'entretien (v0.7.0)
15. Page de téléchargement `hugogodart.github.io/glaux` (GitHub Pages, dossier `docs/`)
16. Rubrique « États-Unis » : taux de la Fed, inflation, chômage, taux à 10 ans, comparés à la zone euro (v0.8.0)
17. Taux annoncé dès la décision, prévisions, 7 séries d'Eurostat, historique « 10 ans » et « Max » ← **ici** (v0.9.0)
