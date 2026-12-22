// Démo web de la fenêtre « Conjoncture » : le code de l'app (src/desk.ts), sous un bandeau qui
// dit de quand datent les chiffres et où télécharger Glaux. Construite par `bash demo.command`.

import "../desk";
import { formatFullPeriod } from "../format";
import { lang } from "../i18n";
import { demoDate, demoHasNews, switchLanguage } from "./core";
import { listen } from "./event";

const TEXTS = {
  fr: {
    title: "Glaux · Démo",
    text: (date: string) => `Démo de Glaux, chiffres du ${date}. L'application les met à jour toute seule.`,
    download: "Télécharger Glaux",
    method: "Méthodologie",
    other: "EN",
    failed: "La démo n'a pas pu charger ses données. Rechargez la page, ou revenez plus tard.",
  },
  en: {
    title: "Glaux · Demo",
    text: (date: string) => `Glaux demo, figures as of ${date}. The app keeps them up to date by itself.`,
    download: "Download Glaux",
    method: "Methodology",
    other: "FR",
    failed: "The demo could not load its data. Reload the page or come back later.",
  },
};

const set = (id: string, text: string) => {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
};

async function renderBanner(): Promise<void> {
  const texts = TEXTS[lang()];
  document.title = texts.title;
  set("demo-download", texts.download);
  set("demo-method", texts.method);
  set("demo-lang", texts.other);
  try {
    set("demo-text", texts.text(formatFullPeriod(await demoDate(), false)));
  } catch {
    set("demo-text", texts.failed);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  document.getElementById("demo-lang")?.addEventListener("click", () => void switchLanguage());
  // Après desk.ts, qui choisit la langue en recevant le tableau de bord.
  void listen("dashboard-updated", () => void renderBanner());
  window.setTimeout(() => void renderBanner(), 0);
  void demoDate().then(renderBanner, renderBanner);
  void demoHasNews().then((has) => {
    for (const id of ["news-title", "desk-news"]) document.getElementById(id)?.toggleAttribute("hidden", !has);
  });
});
