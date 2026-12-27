# Glaux

**Euro area macro dashboard in your menu bar (Mac) or system tray (Windows).**
ECB deposit rate, inflation (headline, core, services), €STR, 10-year sovereign yield and the AAA yield curve, EUR/USD, unemployment, GDP growth, M3 and bank lending, plus a real policy rate, the 2-10 year slope and 10-year spreads against Germany computed by Glaux. Public debt, 16 central banks, a map of the 27 EU countries and any month since 2001. In English and French.

Data comes straight from the official APIs of the European Central Bank and Eurostat. No account, no tracking.

**Download page / Page de téléchargement : [hugogodart.github.io/glaux](https://hugogodart.github.io/glaux/)**

> **En français.** Glaux est un tableau de bord macro de la zone euro, dans la barre des menus (Mac) ou la zone de notification (Windows) : taux de la BCE, inflation, €STR, taux à 10 ans, EUR/USD, chômage, croissance du PIB, climat économique, production industrielle, ventes au détail, prévisions de la BCE, taux réel, pente des taux, taux à 10 ans et écarts avec l'Allemagne par pays (3 au choix). Données officielles de la BCE et d'Eurostat, sans compte ni pistage. Installation ci-dessous ; sur Mac, la première ouverture passe par Réglages Système › Confidentialité et sécurité › « Ouvrir quand même ».

**Try the demo in your browser / Essayer la démo dans le navigateur : [hugogodart.github.io/glaux/demo](https://hugogodart.github.io/glaux/demo/)**

## Screenshots / Aperçu

Today: the key euro area figures placed in their last 10 years, what drives inflation, and what stands out.

![Today, 25 December 2026: inflation eases to 3.7%, France-Germany 10-year spread at its highest since 2011](docs/aujourdhui.png)

One page per release: what the ECB expected, the published figure, and which component explains the gap.

![Inflation in November 2026: 3.7% published, 3.4% expected by the ECB, with the share of each component in the gap](docs/fiche-inflation.png)

Time machine: the past months most like November 2026 on 10 measures, and what came next. A resemblance, not a forecast.

![June 2008 is the past month most like November 2026; the chart shows how inflation evolved afterwards](docs/remonter-le-temps.png)

Any month since 2001, with what the ECB expected at the time against what happened.

![June 2008: map of inflation in the EU, and ECB inflation projections against actual figures](docs/prevu-et-reel-2008.png)

Euro area heatmap: 19 indicators over 13 months, coloured by where each value stands in the last 10 years (orange: high, blue: low). In English or French, for the euro area and 8 countries.

![Euro area heatmap: prices, activity, jobs, rates, money and credit from November 2025 to November 2026](docs/carte-zone-euro.png)

Public debt: the euro area and 8 countries, and France if its primary balance rose enough to stabilise debt.

![Public debt: debt, balance, rate paid and growth by country, and French debt over the next 10 years](docs/dette-publique.png)

16 central banks, and how the 2-year yield moved on each ECB decision day.

![Policy rates of 16 central banks, and the 2-year yield on each ECB decision day since July 2022](docs/banques-centrales.png)

![Map of Europe: inflation in the 27 EU countries, November 2026](docs/carte-europe.png)

Exported images (landscape 1200 × 675), with official data:

<img src="docs/fiche-zone-euro.jpg" width="560" alt="Euro area macro sheet: key points in four sentences, a table and four charts">

![Unemployment in France over 5 years, compared with the euro area (dashed line)](docs/chomage-france.png)

Monthly macro note (4:5 PDF): cover, prices, rates and monetary policy.

![Monthly macro note: cover with four key figures, prices page, rates page](docs/note-macro.jpg)

## Features

- 25 indicators to choose from: latest value, change over 1 month (year-on-year growth for GDP) and a 1-year mini chart
- AAA euro area yield curve from 3 months to 30 years, compared with 1 or 5 years ago, and the 2-10 year slope
- Inflation (headline, core, services), unemployment and GDP growth (quarter on quarter, year on year) for the euro area or a country of your choice (Germany, France, Italy, Spain, Greece, Portugal, Belgium, Netherlands), compared with the euro area on the chart
- Activity and prices from Eurostat: economic sentiment (ESI), consumer confidence, industrial production, retail sales, and inflation broken down into energy, food and goods, for the euro area or a country
- Forecasts under the chart: ECB staff projections and the ECB Survey of Professional Forecasters for inflation, core inflation, GDP and unemployment, with the latest revisions
- The new ECB deposit rate as soon as it is decided, days before it takes effect
- 10-year government bond yields by country (Germany, France, Italy, Spain, Greece, Portugal, Belgium, Netherlands; monthly averages), up to three side by side
- 10-year spreads against Germany for up to three countries of your choice (France, Italy, Spain, Greece, Portugal, Belgium, Netherlands), on one row and one chart
- Detail view: chart over 1, 5 or 10 years or the full history (back to the 1990s for most series), low and high, a two-line explanation
- Image export in three formats: portrait 1080 × 1350 (LinkedIn, Instagram), landscape 1200 × 675 (LinkedIn, X) and story 1080 × 1920 (TikTok, Reels), saved as PNG or copied to paste straight into a post
- LinkedIn carousel: one PDF with a cover, one page per indicator shown and a sources page
- Monthly macro note: the month's key facts written from the data (every figure dated, no generated opinion), your own analysis, a ready-to-paste LinkedIn post and a 4:5 PDF
- Excel export of all historical series (daily, monthly, by country, Eurostat, quarterly, yield curve and forecast sheets, sources), in one click
- Choose which indicators to show and drag them into your own order; the panel shrinks to fit
- Glaux window (⌘D / Ctrl+D), dark or light, with one screen at a time:
  - Today: one sentence, the key euro area indicators placed in their last 10 years (8 at first, 12 on demand), what drives inflation (energy, services, food, goods), figures at their highest or lowest in years, next releases and news
  - News: releases from the ECB, Eurostat, Insee and the Fed, from their own public feeds, by source and topic
  - Calendar and surprises: what the ECB expects before each inflation and GDP release, and the gap with the published figure over the last 12 months; and the latest releases and revisions. Each inflation or GDP release and each ECB decision has its own page: before, the expected figure, the usual gap and what can move it; after, the surprise and which component explains it. Exports as an image
  - Central banks: policy rates of 16 central banks (last move, change over 1 year, 10-year chart against the ECB), and how the 2-year and 10-year yields moved on each ECB decision day since July 2022, next to an ordinary day
  - Map of Europe: inflation, unemployment, GDP, 10-year yields, public debt and balance for the 27 EU countries, at any date since 2001, with a replay
  - Inflation simulator: a yearly pace for each component, inflation month by month until the end of next year, next to the ECB's quarterly path and its scenarios
  - Euro area and countries, in two views. Heatmap: 19 indicators over 13 months, coloured by where each value stands in its own 10-year history, for the euro area or any of the 8 countries. Sheet: every figure compared over the same period, against the euro area or a country of your choice, exported as an A4 PDF
- Understand: 35 short written explanations of the indicators and calculations, in the app and searchable (Cmd/Ctrl + F), with the latest euro area figure
- Time machine: go back to any month since 2001 to see what the ECB expected for inflation, growth and unemployment, and what happened; and "when have we seen this before?": the past months closest to today on 10 measures, and what came next
- Public debt: for the euro area and 8 countries, debt, balance, the rate paid on debt against nominal growth, and what is missing to stabilise debt; plus a 10-year projection with adjustable growth, borrowing rate and primary balance
- Forecast journal: write down a dated forecast (inflation, GDP, unemployment, ECB rate, 10-year yields) with your reasoning; Glaux checks it against the first published figure and against simply assuming no change
- Taylor rule: the rate given by the latest euro area figures against the ECB deposit rate, over 10 years, with every assumption adjustable (inflation measure, neutral rate, equilibrium unemployment, weights)
- Enlarge the panel to see the list and a large chart side by side; drag it by its header to move it
- Calendar: next ECB decision and next flash inflation and GDP releases (Eurostat), with a reminder on the day
- Notifications when the ECB changes rates or a new inflation or GDP figure comes out
- Global shortcut ⌃⌥G (Mac) / Ctrl+Alt+G (Windows) to open the panel from any app, even when the icon is hidden by the notch or in the Windows overflow area
- Opens at login (optional, set on first launch or from the icon's menu)
- United States section (optional, off by default): Fed funds rate, US inflation, US unemployment and 10-year Treasury yield, each charted against its euro area counterpart (deposit rate, HICP, unemployment, German Bund)
- Works offline with the last downloaded data
- Signed automatic updates

## Install

Download the latest version from [Releases](../../releases/latest):

| Computer | File |
|---|---|
| Mac (Apple chip or Intel) | `Glaux_x.y.z_universal.dmg` |
| Windows 10 or 11 | `Glaux_x.y.z_x64-setup.exe` |

Mac: macOS 14 Sonoma or later.

### First launch on Mac

The first time you open Glaux, macOS asks you to confirm it:

1. Open the DMG, drag Glaux into Applications, then open it. macOS says it cannot verify the app: click **Done**.
2. Open **System Settings › Privacy & Security**, scroll down to **Security** and click **Open Anyway** next to Glaux, then confirm with your password.

On macOS 14 Sonoma, Control-click Glaux in Applications and choose **Open** instead.

Glaux then opens its panel with a short welcome screen. Its icon lives in the menu bar, at the top right; on a MacBook with a notch it can be hidden when the menu bar is full: use ⌃⌥G.

### First launch on Windows

On first install, Windows SmartScreen may show "Windows protected your PC": click **More info**, then **Run anyway**.

Glaux then opens its panel with a short welcome screen. If its icon is not visible in the notification area, click the **^** arrow next to the clock and drag the Glaux icon onto the taskbar, or use Ctrl+Alt+G.

## Privacy

- No account, no analytics, no tracking.
- Glaux only connects to the ECB (data portal and key rates page), to Eurostat (both every 6 hours, and again after a scheduled release) and to GitHub (every 6 hours, to check whether a new version exists and to read the ECB, inflation and GDP release calendar).
- Only if you open the matching screen of the Glaux window, it also connects to Insee and the Federal Reserve (news feeds) and to the Bank for International Settlements (central bank rates). Clicking a headline opens the original page in your browser.
- Only if you show the United States section, it also connects to the Federal Reserve Bank of New York (Fed rate) and the US Bureau of Labor Statistics (inflation, unemployment), at most every 2 hours.
- Data and settings stay on your computer.

## Build from source

Requires Node.js and Rust.

```bash
npm install
npm run tauri dev
```

Developer notes (in French): [LISEZMOI.md](LISEZMOI.md). Sources and calculations: [methodology page](https://hugogodart.github.io/glaux/methodologie.html).

## Disclaimer

Glaux is an independent project, not affiliated with the European Central Bank or Eurostat. Figures are shown as published by these institutions. Nothing in Glaux is investment advice.

© 2026 Hugo Godart. All rights reserved.
