// « Comprendre » : les explications écrites de l'app (affichage et recherche : desk-help.ts).
// Elles résument la page Méthodologie du site : changer l'une oblige à relire l'autre.
// Les exemples chiffrés sont inventés et le disent (« par exemple ») ; les vrais chiffres viennent
// de l'écran Aujourd'hui, par `figure`.

/** Question, réponse, puis formule ou exemple si elle aide. */
type Text = [question: string, answer: string, formula?: string];

export type Topic = {
  id: string;
  /** Écrans concernés ; le premier est celui que le bouton ouvre. */
  screens: string[];
  /** Ligne de l'écran Aujourd'hui dont le dernier chiffre est rappelé. */
  figure?: string;
  /** Autres mots qui mènent ici, français et anglais mêlés. */
  words: string;
  fr: Text;
  en: Text;
};

export const TOPICS: Topic[] = [
  {
    id: "inflation", screens: ["today", "map", "europe", "simulator"], figure: "hicp",
    words: "ipch hicp prix hausse cpi prices panier",
    fr: ["Que mesure l'inflation ?", "La hausse sur un an du prix d'un panier de biens et de services, calculée de la même façon dans toute l'Union (indice IPCH d'Eurostat). La BCE vise 2 % à moyen terme. Une inflation qui recule ne veut pas dire que les prix baissent : ils montent moins vite.", "Par exemple, 3 % : le panier qui coûtait 100 € il y a un an en coûte 103."],
    en: ["What does inflation measure?", "The rise over one year in the price of a basket of goods and services, measured the same way across the EU (Eurostat's HICP). The ECB aims for 2% over the medium term. Lower inflation does not mean falling prices: they rise more slowly.", "For example, 3%: a basket that cost €100 a year ago now costs €103."],
  },
  {
    id: "core", screens: ["today", "map", "calendar"], figure: "core_inflation",
    words: "sous-jacente core noyau tendance underlying",
    fr: ["À quoi sert l'inflation sous-jacente ?", "Elle laisse de côté l'énergie, l'alimentation, l'alcool et le tabac, dont les prix bougent beaucoup d'un mois à l'autre. Ce qui reste montre mieux la tendance, surtout celle des services, liée aux salaires. La BCE la suit de près, mais son objectif de 2 % porte sur l'inflation totale."],
    en: ["What is core inflation for?", "It leaves out energy, food, alcohol and tobacco, whose prices swing a lot from month to month. What remains shows the trend better, especially in services, which follow wages. The ECB watches it closely, but its 2% target is for total inflation."],
  },
  {
    id: "contributions", screens: ["today", "simulator"], figure: "energy_inflation",
    words: "decomposition contribution energie services alimentation biens poids weight energy food goods breakdown vient",
    fr: ["Comment Glaux décompose-t-il l'inflation ?", "La contribution d'une composante dépend de la hausse de ses prix et de son poids dans le panier. Les quatre contributions, additionnées, redonnent l'inflation. Glaux les calcule avec les indices et les poids d'Eurostat : l'écart avec celles qu'Eurostat publie est de 0,02 point au plus.", "Par exemple, une composante qui pèse 10 % du panier et augmente de 20 % ajoute environ 2 points d'inflation."],
    en: ["How does Glaux break inflation down?", "A component's contribution depends on how much its prices rise and on its weight in the basket. The four contributions add up to inflation. Glaux works them out from Eurostat indices and weights: they differ from those Eurostat publishes by 0.02 points at most.", "For example, a component that makes up 10% of the basket and rises by 20% adds about 2 points of inflation."],
  },
  {
    id: "base", screens: ["simulator", "today"],
    words: "base effet effect an dernier saison season",
    fr: ["Pourquoi l'inflation bouge-t-elle sans nouvelle hausse de prix ?", "Parce qu'elle compare toujours au même mois de l'an dernier. Si les prix avaient bondi à ce moment-là, la comparaison devient plus facile et l'inflation recule, même si rien ne change ce mois-ci. C'est l'effet de base."],
    en: ["Why does inflation move without any new price rise?", "Because it always compares with the same month last year. If prices jumped back then, the comparison gets easier and inflation falls, even if nothing changes this month. This is the base effect."],
  },
  {
    id: "gdp", screens: ["today", "map", "europe"], figure: "gdp_yoy",
    words: "pib gdp croissance growth trimestre quarter recession volume",
    fr: ["PIB sur 1 trimestre ou sur 1 an ?", "Sur 1 trimestre, on voit les retournements tôt, mais le chiffre est agité. Sur 1 an, il est plus calme et plus tardif. Les deux sont en volume (l'inflation est retirée) et corrigés des saisons. Le PIB est souvent révisé, parfois plusieurs mois après."],
    en: ["GDP over one quarter or one year?", "Over one quarter, turning points show early but the figure is jumpy. Over one year it is steadier and slower. Both are in volume (inflation taken out) and seasonally adjusted. GDP is often revised, sometimes months later."],
  },
  {
    id: "unemployment", screens: ["today", "map", "europe"], figure: "unemployment",
    words: "chomage unemployment emploi travail jobs labour actifs bit ilo",
    fr: ["Qui est compté comme chômeur ?", "Une personne de 15 à 74 ans sans emploi, disponible et qui cherche activement du travail. Le taux est leur part dans la population active, donc parmi les personnes en emploi ou au chômage, pas dans toute la population. Le chômage réagit après la croissance, souvent avec plusieurs trimestres de retard."],
    en: ["Who counts as unemployed?", "A person aged 15 to 74 without a job, available, and actively looking for one. The rate is their share of the labour force, meaning people in work or unemployed, not of the whole population. Unemployment reacts after growth, often several quarters later."],
  },
  {
    id: "esi", screens: ["today", "map"], figure: "esi",
    words: "climat esi economique sentiment confiance enquete survey menages moral confidence",
    fr: ["Comment lire le climat économique ?", "C'est une enquête mensuelle de la Commission européenne auprès des entreprises et des ménages, résumée en un indice. 100 est sa moyenne de longue période : au-dessus, le moral est meilleur que d'habitude. Elle sort avant le PIB et la production, mais elle mesure des opinions, pas de l'activité."],
    en: ["How do I read economic sentiment?", "It is a monthly European Commission survey of firms and households, summed up in one index. 100 is its long-run average: above it, morale is better than usual. It comes out before GDP and production, but it measures opinions, not activity."],
  },
  {
    id: "industry", screens: ["today", "map"], figure: "industry",
    words: "production industrielle usines ventes detail retail factory commerce",
    fr: ["Que disent la production industrielle et les ventes au détail ?", "La production industrielle suit ce qui sort des usines, de l'énergie et des mines, sans la construction. Les ventes au détail suivent la consommation en magasin, sans l'automobile. Les deux sont en volume et sur un an. Elles donnent une idée du PIB avant sa sortie, mais ne couvrent pas les services, bien plus gros."],
    en: ["What do industrial production and retail sales say?", "Industrial production tracks the output of factories, energy and mining, without construction. Retail sales track shop spending, without cars. Both are in volume, over one year. They hint at GDP before it is out, but miss services, which are far larger."],
  },
  {
    id: "deposit", screens: ["today", "banks", "map"], figure: "deposit_rate",
    words: "depot deposit bce taux directeur ecb key rate politique monetaire monetary policy facilite estr",
    fr: ["Pourquoi suivre le taux de dépôt de la BCE ?", "C'est ce que la BCE verse aux banques pour l'argent qu'elles lui laissent jusqu'au lendemain. Aucune banque n'a intérêt à prêter beaucoup moins cher : il guide donc tous les taux courts, puis les crédits. Une décision s'applique quelques jours après son annonce."],
    en: ["Why watch the ECB deposit rate?", "It is what the ECB pays banks on money left with it overnight. No bank gains from lending for much less, so it steers all short-term rates, then loans. A decision takes effect a few days after it is announced."],
  },
  {
    id: "real", screens: ["map"],
    words: "reel real taux rate inflation deduite ex post",
    fr: ["Comment est calculé le taux directeur réel ?", "C'est le taux de dépôt en fin de mois, moins l'inflation du même mois. S'il est négatif, l'argent placé à ce taux perd du pouvoir d'achat et la politique monétaire freine peu. C'est un taux constaté : il ne tient pas compte de l'inflation attendue.", "Taux réel = taux de dépôt − inflation. Par exemple : 2 % − 3 % = −1 %."],
    en: ["How is the real policy rate worked out?", "It is the deposit rate at the end of the month minus inflation in the same month. If it is negative, money placed at that rate loses purchasing power and policy does little to slow the economy. It looks at past inflation, not expected inflation.", "Real rate = deposit rate − inflation. For example: 2% − 3% = −1%."],
  },
  {
    id: "yield", screens: ["today", "europe", "map"], figure: "yield_10y",
    words: "obligation bond taux 10 ans bond yield souverain emprunt etat long",
    fr: ["Que raconte le taux à 10 ans ?", "C'est ce que paie un État pour emprunter à 10 ans. Il reflète les taux courts que les marchés attendent, l'inflation à venir et une prime pour le risque. Quand il monte, le prix des obligations déjà émises baisse. Il pèse aussi sur les crédits immobiliers et sur le coût de la dette publique."],
    en: ["What does the 10-year yield tell us?", "It is what a government pays to borrow for 10 years. It reflects the short-term rates markets expect, future inflation and a premium for risk. When it rises, the price of existing bonds falls. It also weighs on mortgages and on the cost of public debt."],
  },
  {
    id: "spread", screens: ["today", "map"], figure: "spread_fr",
    words: "spread ecart allemagne germany bund france italie oat btp points de base basis points pb bp",
    fr: ["Que veut dire un écart de taux avec l'Allemagne ?", "C'est ce qu'un pays paie en plus de l'Allemagne pour emprunter à 10 ans. L'Allemagne sert de référence car sa dette est vue comme la plus sûre. Un écart qui s'élargit signale en général une inquiétude sur les finances ou la politique du pays.", "En points de base : 100 pb = 1 point. Par exemple, 3,5 % contre 2,5 % : 100 pb."],
    en: ["What does a spread over Germany mean?", "It is how much more than Germany a country pays to borrow for 10 years. Germany is the benchmark because its debt is seen as the safest. A widening spread usually signals worry about a country's finances or politics.", "In basis points: 100 bp = 1 point. For example, 3.5% against 2.5%: 100 bp."],
  },
  {
    id: "slope", screens: ["map"],
    words: "pente slope courbe curve 2-10 inversee inverted recession aaa",
    fr: ["À quoi sert la pente 2-10 ans ?", "C'est le taux à 10 ans moins le taux à 2 ans. En temps normal elle est positive. Négative, elle dit que les marchés attendent des baisses de taux ; c'est arrivé avant plusieurs récessions, surtout aux États-Unis, mais pas à chaque fois. Glaux la calcule sur les États notés AAA, pour ne pas y mêler le risque des pays.", "Pente = taux à 10 ans − taux à 2 ans, en points de base."],
    en: ["What is the 2-10 year slope for?", "It is the 10-year yield minus the 2-year yield. It is normally positive. When negative, it says markets expect rate cuts; this came before several recessions, mostly in the United States, but not every time. Glaux uses AAA-rated governments, to keep country risk out.", "Slope = 10-year yield − 2-year yield, in basis points."],
  },
  {
    id: "money", screens: ["map", "today"], figure: "loans_nfc",
    words: "m3 credit masse monetaire pret loans money supply entreprises menages firms households",
    fr: ["Pourquoi regarder M3 et le crédit ?", "M3 est la monnaie au sens large : billets, dépôts et placements très courts. Le crédit montre si les hausses ou les baisses de taux arrivent jusqu'aux entreprises et aux ménages. Un crédit qui ralentit annonce souvent moins d'investissement."],
    en: ["Why look at M3 and credit?", "M3 is money in the broad sense: cash, deposits and very short-term investments. Credit shows whether rate rises or cuts reach firms and households. Slowing credit often announces weaker investment."],
  },
  {
    id: "place", screens: ["today", "map"],
    words: "place rang 10 ans couleur bleu orange tableau heatmap rank colour percentile extreme tres haut bas",
    fr: ["Que veulent dire la place sur 10 ans et les couleurs ?", "Glaux classe chaque chiffre parmi ceux des 10 dernières années. Orange foncé : dans les 10 % les plus hauts. Bleu foncé : dans les 10 % les plus bas. Ce n'est ni bon ni mauvais signe : un chômage en bleu est une bonne nouvelle, une production en bleu n'en est pas une.", "Place = part des valeurs des 10 dernières années qui sont plus basses."],
    en: ["What do the 10-year place and the colours mean?", "Glaux ranks each figure among those of the last 10 years. Dark orange: in the highest 10%. Dark blue: in the lowest 10%. It is neither good nor bad: blue unemployment is good news, blue production is not.", "Place = share of the last 10 years' values that are lower."],
  },
  {
    id: "unusual", screens: ["today"],
    words: "sort de l'ordinaire inhabituel hasard record depuis unusual chance",
    fr: ["Comment Glaux choisit-il ce qui sort de l'ordinaire ?", "Un chiffre est retenu s'il est dans les 5 % les plus hauts ou les plus bas de ses 10 dernières années, et jamais vu depuis 2 ans au moins. Sur une centaine de séries, le hasard seul en place une dizaine aux extrêmes : Glaux montre les deux nombres pour que tu puisses juger."],
    en: ["How does Glaux pick what is out of the ordinary?", "A figure is kept if it is in the highest or lowest 5% of its last 10 years, and not seen for at least 2 years. Out of a hundred series, chance alone puts about ten at the extremes: Glaux shows both numbers so you can judge."],
  },
  {
    id: "expected", screens: ["calendar"],
    words: "attendu surprise prevision consensus bce expected publication calendrier",
    fr: ["D'où vient l'attendu avant une publication ?", "La BCE prévoit une moyenne par trimestre. Glaux calcule ce qu'il faut pour la tenir, une fois retirés les mois déjà publiés, avec la dernière édition parue avant le chiffre. C'est donc un calcul de Glaux, pas le consensus des marchés, qui est payant. En dessous de 0,15 point, l'écart peut venir des arrondis.", "Par exemple, moyenne prévue 2 %, deux mois publiés à 1,9 % et 2 % : il reste 2,1 % pour le troisième."],
    en: ["Where does the expected figure come from?", "The ECB forecasts a quarterly average. Glaux works out what is needed to meet it, once published months are taken out, using the last edition released before the figure. So it is a Glaux calculation, not the market consensus, which is sold. Below 0.15 points, a gap can come from rounding.", "For example, expected average 2%, two months out at 1.9% and 2%: that leaves 2.1% for the third."],
  },
  {
    id: "hurdle", screens: ["calendar"],
    words: "seuil effet de base mois an plus tot remonte recule hurdle base effect threshold",
    fr: ["À partir de quand l'inflation remonte-t-elle ?", "L'inflation compare les prix à ceux du même mois, un an plus tôt. Quand un nouveau mois arrive, il remplace celui de l'an dernier dans le calcul. Si les prix montent plus sur ce mois que l'an dernier, l'inflation remonte ; s'ils montent moins, elle recule. C'est l'effet de base.", "Par exemple, les prix avaient monté de 0,2 % en décembre 2025 : en décembre 2026, une hausse de 0,3 % fait remonter l'inflation, une hausse de 0,1 % la fait reculer."],
    en: ["When does inflation start rising again?", "Inflation compares prices with the same month a year earlier. When a new month arrives, it replaces last year's in the calculation. If prices rise more over that month than last year, inflation goes up; if they rise less, it goes down. This is the base effect.", "For example, prices rose 0.2% in December 2025: in December 2026, a 0.3% rise pushes inflation up, a 0.1% rise pulls it down."],
  },
  {
    id: "driver", screens: ["calendar"],
    words: "part composante surprise explication energie alimentation services biens ecart share component gap driver",
    fr: ["Comment Glaux trouve-t-il d'où vient une surprise ?", "La BCE prévoit aussi l'énergie, les services, l'alimentation et les biens. Glaux calcule l'attendu du mois pour chacun, comme pour le total, puis multiplie l'écart par le poids de la composante dans les dépenses. Les parts s'additionnent et donnent la surprise totale, à 0,1 point près.", "Par exemple, en novembre 2026 l'énergie est sortie à 17,9 % au lieu de 11,9 %. Avec un poids proche de 9 %, cela ajoute près de 0,6 point à l'inflation."],
    en: ["How does Glaux find where a surprise comes from?", "The ECB also projects energy, services, food and goods. Glaux works out the month's expected figure for each, as for the total, then multiplies the gap by the component's weight in spending. The shares add up to the total surprise, to within 0.1 point.", "For example, in November 2026 energy came out at 17.9% instead of 11.9%. With a weight close to 9%, that adds nearly 0.6 points to inflation."],
  },
  {
    id: "reaction", screens: ["banks"],
    words: "reaction marche decision jour banques centrales market move fed boe snb",
    fr: ["Comment est mesurée la réaction du marché à une décision ?", "C'est le taux des États notés AAA le jour de la décision, moins celui de la veille. La journée mélange la décision et les autres nouvelles, donc Glaux compare avec le mouvement d'un jour ordinaire. Une hausse déjà attendue peut ne rien faire bouger."],
    en: ["How is the market reaction to a decision measured?", "It is the AAA-rated government yield on the day of the decision, minus the day before. The day mixes the decision with other news, so Glaux compares it with an ordinary day's move. A rise that was already expected may move nothing."],
  },
  {
    id: "fed", screens: ["banks"],
    words: "fed fourchette etats-unis us range bri bis taux directeurs policy rates",
    fr: ["Les taux des banques centrales sont-ils comparables ?", "À peu près. Glaux montre le taux que chacune met en avant, publié par la Banque des règlements internationaux. Pour la BCE, c'est le taux de dépôt. Pour la Fed, qui fixe une fourchette, c'est la borne haute. Regarde surtout le sens et la date du dernier mouvement."],
    en: ["Can central bank rates be compared?", "Roughly. Glaux shows the rate each one puts forward, published by the Bank for International Settlements. For the ECB it is the deposit rate. For the Fed, which sets a range, it is the upper bound. Look mainly at the direction and date of the last move."],
  },
  {
    id: "europe", screens: ["europe"],
    words: "carte map couleurs seuils pays map thresholds countries gris union 27",
    fr: ["Comment lire les couleurs de la carte d'Europe ?", "Les seuils sont fixes : une couleur veut dire la même chose en 2009 et aujourd'hui. Ils tiennent compte des crises, donc en période calme beaucoup de pays se ressemblent. Un pays gris n'a pas de chiffre à cette date, ou n'est pas dans l'Union."],
    en: ["How do I read the colours of the map of Europe?", "Thresholds are fixed: a colour means the same in 2009 and today. They allow for crises, so in calm times many countries look alike. A grey country has no figure for that date, or is not in the Union."],
  },
  {
    id: "episodes", screens: ["time"],
    words: "ressemblance episode proche distance similaire passe histoire similar resemblance deja vu",
    fr: ["Comment Glaux trouve-t-il le mois qui ressemble le plus ?", "Chaque mois est décrit par 10 mesures. Glaux regarde leur différence entre deux mois, la compare à ce qui est habituel pour chaque mesure, puis en fait une moyenne : la distance. Sont exclus les mois à moins de 18 mois. Jusqu'à 0,6, c'est très proche ; jusqu'à 1, proche.", "Distance = moyenne quadratique des 10 différences, chacune divisée par sa dispersion habituelle et limitée à 3."],
    en: ["How does Glaux find the most similar month?", "Each month is described by 10 measures. Glaux looks at how they differ between two months, compares this with what is usual for each measure, then averages it: the distance. Months less than 18 months away are left out. Up to 0.6 is very close; up to 1, close.", "Distance = root mean square of the 10 differences, each divided by its usual spread and capped at 3."],
  },
  {
    id: "solid", screens: ["time"],
    words: "solide fragile prudence retire robuste solid caution",
    fr: ["Pourquoi un résultat est-il solide ou fragile ?", "Glaux refait la recherche 10 fois, en retirant une mesure à chaque fois. Si le même épisode reste premier, le résultat est solide. S'il change, il tient trop à une seule mesure. Même solide, une ressemblance n'est pas une prévision : le passé comparable ne compte que quelques cycles."],
    en: ["Why is a result solid or fragile?", "Glaux repeats the search 10 times, removing one measure each time. If the same episode stays first, the result is solid. If it changes, it leans too much on one measure. Even when solid, a resemblance is not a forecast: the comparable past covers only a few cycles."],
  },
  {
    id: "past", screens: ["time"],
    words: "prevu reel erreur projections bce trompe forecast error actual expected",
    fr: ["La BCE se trompe-t-elle souvent ?", "Toutes les prévisions se trompent, surtout quand un choc arrive : personne ne prévoit une guerre ou une pandémie. Sous chaque graphique, Glaux donne l'erreur habituelle des prévisions faites au même moment de l'année pour l'année suivante. Un écart bien plus grand signale un choc.", "Erreur habituelle = moyenne des écarts, sans tenir compte du signe."],
    en: ["Is the ECB often wrong?", "All forecasts miss, mostly when a shock hits: nobody forecasts a war or a pandemic. Under each chart, Glaux gives the usual error of forecasts made at the same time of year for the next year. A much larger gap points to a shock.", "Usual error = average gap, ignoring its sign."],
  },
  {
    id: "simulator", screens: ["simulator"],
    words: "simulateur hypothese scenario choc rythme annuel simulate shock pace",
    fr: ["Comment fonctionne le simulateur d'inflation ?", "Tu choisis à quel rythme annuel montent l'énergie, les services, l'alimentation et les biens. Glaux fait avancer chaque prix mois par mois, ajoute les variations de saison habituelles, puis recalcule l'inflation. Les composantes y sont indépendantes, alors qu'en vrai un choc d'énergie finit par passer dans les autres prix."],
    en: ["How does the inflation simulator work?", "You choose the yearly pace of energy, services, food and goods prices. Glaux moves each price forward month by month, adds the usual seasonal swings, then works inflation out again. Components are independent there, whereas in reality an energy shock ends up in other prices."],
  },
  {
    id: "taylor", screens: ["taylor"],
    words: "taylor regle formule taux ideal rule formula",
    fr: ["Comment est calculée la règle de Taylor ?", "Elle donne le taux qu'une banque centrale fixerait si elle ne regardait que l'inflation et l'activité. Plus l'inflation dépasse 2 %, plus le taux monte. La BCE ne la suit pas, elle regarde surtout l'inflation à venir : l'écart avec son taux est un repère pour discuter, pas une erreur de sa part.", "Taux = taux neutre réel + inflation + 0,5 × (inflation − 2 %) + 0,5 × écart d'activité"],
    en: ["How is the Taylor rule worked out?", "It gives the rate a central bank would set if it looked only at inflation and activity. The further inflation is above 2%, the higher the rate. The ECB does not follow it, it looks mainly at future inflation: the gap with its rate is a talking point, not a mistake.", "Rate = real neutral rate + inflation + 0.5 × (inflation − 2%) + 0.5 × activity gap"],
  },
  {
    id: "neutral", screens: ["taylor"],
    words: "neutre neutral equilibre nawru okun ecart activite output gap neutral r* natural",
    fr: ["Que sont le taux neutre et le chômage d'équilibre ?", "Le taux neutre ne freine ni ne stimule l'économie. Le chômage d'équilibre est celui sous lequel les salaires accélèrent. Aucun des deux ne s'observe : ce sont des estimations, d'où les curseurs. Quand le chômage est sous l'équilibre, l'activité est jugée trop forte et la règle demande un taux plus haut.", "Écart d'activité = 2 × (chômage d'équilibre − chômage)"],
    en: ["What are the neutral rate and equilibrium unemployment?", "The neutral rate neither slows nor boosts the economy. Equilibrium unemployment is the level below which wages speed up. Neither can be observed: they are estimates, hence the sliders. When unemployment is below equilibrium, activity is judged too strong and the rule asks for a higher rate.", "Activity gap = 2 × (equilibrium unemployment − unemployment)"],
  },
  {
    id: "debt", screens: ["debt"],
    words: "dette debt taux paye monte rising croissance boule de neige snowball interets interest growth pib deficit",
    fr: ["Pourquoi comparer le taux payé et la croissance ?", "La dette se mesure en % du PIB. Les intérêts la font monter, la croissance en valeur (inflation comprise) fait grossir le PIB et la réduit. Si le taux payé dépasse la croissance, la dette monte même avec un budget équilibré hors intérêts.", "Taux payé = intérêts des 4 derniers trimestres ÷ dette un an plus tôt"],
    en: ["Why compare the rate paid with growth?", "Debt is measured as a % of GDP. Interest pushes it up; growth in value (inflation included) makes GDP larger and brings it down. If the rate paid is above growth, debt rises even with a balanced budget before interest.", "Rate paid = interest over the last 4 quarters ÷ debt one year earlier"],
  },
  {
    id: "stabilise", screens: ["debt"],
    words: "stabiliser stabilise manque solde primaire effort primary balance stabilise missing",
    fr: ["Comment est calculé l'effort pour stabiliser la dette ?", "Le solde primaire est le solde public sans les intérêts. Glaux calcule celui qui garderait la dette au même niveau, en % du PIB, puis le compare au solde actuel. La différence est ce qui manque, ou ce qui dépasse.", "Solde qui stabilise = dette × (taux − croissance) ÷ (1 + croissance). Par exemple, dette 100 %, taux 3 %, croissance 2 % : environ 1 % du PIB."],
    en: ["How is the effort to stabilise debt worked out?", "The primary balance is the public balance without interest. Glaux works out the one that would keep debt at the same level, as a % of GDP, then compares it with the current balance. The difference is what is missing, or in excess.", "Stabilising balance = debt × (rate − growth) ÷ (1 + growth). For example, debt 100%, rate 3%, growth 2%: about 1% of GDP."],
  },
  {
    id: "projection", screens: ["debt"],
    words: "projection 10 ans duree refinancement avenir maturity future curseur",
    fr: ["Que vaut la projection de la dette sur 10 ans ?", "C'est un calcul à hypothèses fixes, celles des trois curseurs. Chaque année, une partie de la dette arrive à échéance et passe au taux des nouveaux emprunts : une hausse des taux met donc des années à se voir. Glaux ne compte pas l'effet d'un effort budgétaire sur la croissance."],
    en: ["What is the 10-year debt projection worth?", "It is a calculation with fixed assumptions, those of the three sliders. Each year, part of the debt matures and moves to the rate on new borrowing, so a rise in rates takes years to show. Glaux does not count the effect of budget cuts on growth."],
  },
  {
    id: "journal", screens: ["journal"],
    words: "mes previsions journal bilan erreur score forecast track record",
    fr: ["Comment mes prévisions sont-elles notées ?", "Tu ne peux prévoir qu'un chiffre pas encore publié, et une prévision ne se modifie pas. Glaux compare ton erreur moyenne à celle de quelqu'un qui dirait « rien ne change ». Faire mieux que lui est déjà difficile. En dessous de 10 prévisions vérifiées, on ne peut rien conclure."],
    en: ["How are my forecasts scored?", "You can only forecast a figure not yet published, and a forecast cannot be edited. Glaux compares your average error with that of someone who says “nothing changes”. Beating them is already hard. Below 10 checked forecasts, nothing can be concluded."],
  },
  {
    id: "news", screens: ["press"],
    words: "actualites presse theme source insee eurostat news topic",
    fr: ["D'où viennent les actualités ?", "Des flux publics de la BCE, d'Eurostat, de l'Insee et de la Fed, sans journal ni réseau social. Le thème est attribué selon les mots du titre, sans interprétation : il peut se tromper. Un clic ouvre la page d'origine."],
    en: ["Where does the news come from?", "From the public feeds of the ECB, Eurostat, Insee and the Fed, with no newspaper or social network. The topic is assigned from the words of the title, without interpretation: it can be wrong. A click opens the original page."],
  },
  {
    id: "revisions", screens: ["sources", "calendar"],
    words: "revision change passe rapide estimation flash fraicheur mise a jour update revised",
    fr: ["Pourquoi un chiffre passé a-t-il changé ?", "Les instituts publient d'abord une estimation, puis la corrigent quand ils reçoivent plus de réponses. Le PIB, la production et les ventes bougent le plus. Glaux montre toujours la dernière version, pas celle que les marchés avaient sous les yeux à l'époque."],
    en: ["Why did a past figure change?", "Statistical offices first publish an estimate, then correct it as more answers come in. GDP, production and sales move the most. Glaux always shows the latest version, not the one markets had in front of them at the time."],
  },
  {
    id: "forecasts", screens: ["sources"],
    words: "glaux prevision conseil investissement ia intelligence artificielle ai forecast advice pmi",
    fr: ["Glaux fait-il des prévisions ?", "Non. Il reprend celles de la BCE telles quelles, et ses simulateurs appliquent tes hypothèses. Les explications que tu lis ici sont écrites à l'avance : l'app ne contient pas d'IA. Il n'y a ni PMI ni consensus de marché, qui sont payants. Rien n'est un conseil en investissement."],
    en: ["Does Glaux make forecasts?", "No. It takes the ECB's as they are, and its simulators apply your assumptions. The explanations you read here are written in advance: the app contains no AI. There are no PMIs or market consensus, which are sold. Nothing here is investment advice."],
  },
];
