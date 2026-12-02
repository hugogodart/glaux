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
cargo test -- --ignored --nocapture # téléchargement réel des 80 séries BCE (Internet)
```

## Données

Source : API publique de la BCE (sans clé, sans compte). Les séries sont définies dans `src-tauri/src/ecb.rs` :
les 11 indicateurs BCE du panneau, plus les taux à 10 ans de 8 pays (Allemagne, France, Italie, Espagne, Grèce,
Portugal, Belgique, Pays-Bas ; jeu `IRS`, statistiques de convergence : moyennes mensuelles, publiées environ
3 semaines après la fin du mois). La BCE ne publie pas de taux quotidien par pays.
- Zone euro ou par pays (V3) : inflation (totale, sous-jacente, services) et chômage existent aussi pour les
  8 pays (`BY_COUNTRY` dans `ecb.rs` : mêmes clés BCE, `U2` remplacé par le code pays, ex.
  `HICP.M.FR.N.000000.4D0.ANR`), téléchargés avec la zone euro (voir « Téléchargement »).
  Dans la vue détail, des pastilles « ZE DE FR IT… » choisissent la zone euro ou un pays : la ligne du panneau
  affiche alors ce pays (« France · oct. 2026 ») et la courbe de la zone euro reste en pointillés pour
  comparer (vue détail et image exportée). Choix enregistré dans prefs.json (`countries`, commande
  `set_country`) ; les alertes et le taux directeur réel restent calculés sur la zone euro.
- Taux à 10 ans par pays (V3) : une ligne (« groupe » `yields`) pour 3 pays au plus, choisis par l'utilisateur
  (Allemagne, France, Italie par défaut), en %, variation en points ; juste après « Taux souverain 10 ans »
  (moyenne quotidienne de la zone euro), courbes superposées en vue détail et à l'export.
- PIB (v0.5) : croissance en volume sur 1 trimestre (`gdp_qoq`, affichée) et sur 1 an (`gdp_yoy`, masquée par
  défaut), jeu `MNA` (comptes nationaux d'Eurostat), CVS-CJO, zone euro ou un des 8 pays. **Trimestriel** :
  dates « 2026-Q3 » (`Frequency::Quarterly` dans `data.rs`), affichées « T3 2026 » / « Q3 2026 ». Sous la
  valeur sur 1 trimestre, depuis la v0.6 : la croissance sur 1 an du même trimestre (« +1,3 % sur 1 an »,
  champ `annual` de `store.rs`), plus parlante que l'écart entre deux trimestres (repli : « sur 1 trimestre »). Zone euro = `I10` (21 pays à composition fixe, Bulgarie comprise depuis le 1er janvier
  2026 : `I9` s'arrête au 1er trimestre 2026), unité `EUR` ; pays : unité `XDC` (la série `EUR` n'existe pas en
  croissance). Les deux clés diffèrent sur deux dimensions : 3 requêtes (zone euro ; pays sur 1 trimestre ;
  pays sur 1 an, `download_group` dans `ecb.rs`).
- Depuis la V3 : inflation sous-jacente et des services (jeu `HICP`), M3, crédit aux entreprises et aux ménages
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
Téléchargement : 80 séries en 15 requêtes (`ecb::downloads`), 4 à la fois (`PARALLEL_DOWNLOADS`). La BCE met
~2 s à répondre quelle que soit la taille : les séries dont les clés ne diffèrent que par une dimension partent
ensemble (`combined_key` : « HICP.M.U2+DE+FR+….N.000000.4D0.ANR », courbe « …SR_3M+SR_6M+… », taux par pays,
crédit) ; la réponse est triée par la colonne `KEY`. Le taux de dépôt reste seul (requête de la valeur d'avant).

## Agenda (décisions BCE, inflation flash, PIB flash)

Bandeau sous l'en-tête et rappels du jour J. Le bandeau a deux cases : la décision BCE, puis la prochaine
statistique d'Eurostat (inflation, ou PIB quand il sort avant : 4 fois par an ; `bannerEvents` dans `src/agenda.ts`).
PIB flash (v0.7) : estimation rapide d'Eurostat vers 30 jours après la fin du trimestre, à 11 h ; rappel le matin
même, ligne dans la note macro, et alerte quand le nouveau trimestre arrive dans les données de la BCE
(`new_gdp_alert`, « PIB du 4e trimestre 2026 : +0,3 % », clic : vue détail du PIB). Le jeu `MNA` de la BCE peut
recevoir le trimestre quelques jours après Eurostat : l'alerte part à l'arrivée des données, pas à 11 h.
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
- Vérifier les vrais téléchargements : `cd src-tauri && cargo test -- --ignored` (BCE et États-Unis).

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
- « Trimestriel » : croissance du PIB sur 1 trimestre et sur 1 an, zone euro puis 8 pays (18 colonnes) ; dates en
  texte « 2026-T3 » (une date Excel afficherait le premier mois du trimestre).
- « Courbe des taux » : taux quotidiens de chaque échéance, de 3 mois à 30 ans.
- « Sources » : clé BCE ou calcul de chaque colonne, unité, date du dernier téléchargement.
Vraies dates Excel, formats de nombre par unité, en-tête figé, filtres ; titres dans la langue de Glaux.

## Indicateurs affichés

Icône « réglages » dans l'en-tête (ou ⌘,) : écran « Indicateurs affichés ».
- Clic sur une ligne (ou Espace) : l'afficher ou la masquer. Le dernier indicateur affiché ne se masque pas.
- Trois rubriques, dans cet ordre (`Section` dans `store.rs`) : « Zone euro » (taux de la BCE, €STR, taux
  souverain 10 ans, courbe AAA, EUR/USD, M3, crédit), « Zone euro ou par pays » (inflation, sous-jacente,
  services, chômage, PIB sur 1 trimestre et sur 1 an, taux 10 ans par pays), « Calculés par Glaux ».
- Glisser une ligne (ou ↑ ↓ au clavier) : changer l'ordre, à l'intérieur de sa rubrique. Les séries de la BCE
  restent avant les indicateurs calculés par Glaux, pour ne pas mélanger données officielles et calculs.
- 9 lignes affichées par défaut depuis la v0.6 (taux de dépôt, taux souverain 10 ans, courbe AAA, EUR/USD,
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
- Liens et numéro de version lus par le navigateur du visiteur dans l'API GitHub (dernière version publiée) ;
  sans réponse (limite de 60 requêtes par heure et par adresse), les liens mènent à la page Releases.
- Rien à faire à chaque version : la page suit la dernière version publiée. Modifier un texte : éditer
  `docs/index.html` (blocs `data-lang="fr"` et `data-lang="en"`), commit, push ; en ligne en une minute.
- Activation (une fois) : GitHub › dépôt › Settings › Pages › Build and deployment › Source « Deploy from a
  branch » › branche `main`, dossier `/docs` › Save.

## Entretien : les gestes à connaître

| Quand | Quoi | Comment |
|---|---|---|
| Chaque année (décembre) | Dates de l'agenda | Compléter les trois listes d'`agenda.json` (sources en tête du fichier), puis `git add agenda.json && git commit -m "Calendrier 2028" && git push`. Le test « Tests » de GitHub vérifie le fichier ; pas de nouvelle version. |
| Avant chaque version | Vérifications | `cd src-tauri && cargo test && cd .. && npx tsc --noEmit && npm run tauri dev`, puis `bash publier.command` (1 = correctif, 2 = nouveautés). |
| Tous les 2-3 mois | Failles connues | `npm audit` et `cd src-tauri && cargo audit`. En cas de faille : `cargo update -p <paquet>` ou `npm update <paquet>`, vérifications ci-dessus, puis version corrective. |
| Un indicateur reste vide (« — ») | Série de la BCE modifiée | `cd src-tauri && cargo test -- --ignored` télécharge toutes les séries et nomme celle qui manque. Chercher sa nouvelle clé sur data.ecb.europa.eu, la remplacer dans `SERIES` (`ecb.rs`), vérifier l'intitulé officiel. |
| Compilation GitHub en rouge | Lire l'erreur | Onglet Actions › étape en rouge. Machines Mac indisponibles : `gh run rerun <numéro> --failed`. Rien n'est publié tant que le brouillon n'est pas validé. |
| Toujours | Clé de signature | `~/.tauri/glaux.key` et son mot de passe, sauvegardés hors de l'ordinateur : sans eux, plus aucune mise à jour possible pour les apps installées. |
| Jamais | — | Changer l'identifiant ou l'éditeur (`tauri.conf.json`), mettre une clé ou un mot de passe dans le dépôt, publier sans les vérifications. |

## Sécurité

Audit du 28/11/2026 (code, configuration, dépendances, chaîne de publication).
- Interface : CSP stricte dans `tauri.conf.json` (aucun script ni contenu extérieur, pas d'`innerHTML`). Permissions
  minimales dans `capabilities/default.json` : écouter les événements, masquer le panneau, le déplacer. Tout le
  reste passe par les commandes de `main.rs`, qui vérifient leurs entrées (PNG et JPEG reconnus par leur signature,
  noms de fichiers construits à partir de valeurs connues, mois de la note au format « AAAA-MM », texte limité).
- Réseau : HTTPS uniquement, vers la BCE et GitHub (`agenda.json` validé : dates, ordre, nombre ; fichier invalide
  ignoré), délai maximal de 20 s ; vers la Fed de New York et le BLS seulement si la rubrique « États-Unis » est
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
| `src-tauri/src/ecb.rs` | Définition des 62 séries BCE, requêtes groupées (12), lecture du CSV |
| `src-tauri/src/data.rs` | Observations, fréquences, dernière valeur, variation, mini-courbe, historique |
| `src-tauri/src/agenda.rs` | Calendrier des décisions BCE et des inflations flash (dates intégrées + `agenda.json` publié) et rappels du jour J |
| `agenda.json` | Calendrier publié, lu par les apps installées (**à compléter chaque année**) |
| `src-tauri/src/macos_notify.rs` | Notifications Mac (UNUserNotificationCenter, repli osascript en mode dev) |
| `src-tauri/src/alerts.rs` | Textes des notifications : changement de taux BCE, nouvelle inflation |
| `src-tauri/src/i18n.rs` | Langue (système ou choix), noms des mois et nombres en FR / EN |
| `src-tauri/src/usa.rs` | Données américaines (v0.8) : Fed de New York, Bureau of Labor Statistics |
| `src-tauri/src/excel.rs` | Export Excel des historiques (feuilles quotidienne, mensuelle, par pays, courbe des taux, sources) |
| `src-tauri/src/pdf.rs` | Carrousel LinkedIn et note macro : PDF minimal, une image JPEG par page |
| `src-tauri/src/note.rs` | Note macro mensuelle : faits du mois en phrases FR/EN, texte du post LinkedIn |
| `src-tauri/src/updates.rs` | Mises à jour automatiques : vérification au lancement, toutes les 6 h et au réveil, installation au clic |
| `src-tauri/src/store.rs` | Cache local (lecture, écriture, actualisation), indicateurs calculés à la demande (taux réel, pente, écarts), rubriques, préférences (lignes affichées, ordre, pays) ; analyses de la note macro (`notes.json`) |
| `src-tauri/tauri.conf.json` | Fenêtre, identifiant (`io.github.hugogodart.glaux`) et éditeur (« Hugo Godart ») de l'app, icônes, sécurité, mises à jour |
| `src-tauri/windows/installer-hooks.nsh` | Crochet de l'installeur Windows : identifiant actuel redonné aux raccourcis (notifications) |
| `src-tauri/tauri.release.conf.json` | En plus pour les versions publiées : DMG, installeur Windows, fichiers de mise à jour |
| `.github/workflows/` | GitHub Actions : tests à chaque envoi, compilation et brouillon de version à chaque étiquette |
| `premiere-mise-en-ligne.command`, `publier.command` | Mise en ligne (une fois) et publication d'une version |
| `README.md` | Page publique du dépôt (anglais + résumé en français) : installation, confidentialité |
| `src-tauri/capabilities/default.json` | Ce que l'interface a le droit de demander au cœur Rust |
| `src-tauri/Info.plist` | Mac : pas d'icône dans le Dock |
| `src-tauri/icons/` | Icônes générées depuis `app-icon.png` (`npm run tauri icon app-icon.png`) |
| `index.html`, `src/styles.css` | Structure et style du panneau (liste, vue détail, indicateurs affichés) |
| `src/main.ts` | Interface : liste, vue détail, indicateurs affichés (glisser, interrupteurs), hauteur du panneau, boutons, raccourcis |
| `src/chart.ts` | Courbes sans bibliothèque : mini-courbes, courbe de la vue détail, courbe de l'image |
| `src/curve.ts` | Courbe des taux : écart 10 ans − 2 ans, courbes à comparer, échéances de l'axe |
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
16. Rubrique « États-Unis » : taux de la Fed, inflation, chômage, taux à 10 ans, comparés à la zone euro ← **ici** (v0.8.0)
