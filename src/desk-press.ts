// Écran « Actualités » : publications de la BCE, d'Eurostat, de l'Insee et de la Fed, par jour,
// filtrées par source et par thème. Un clic ouvre la page d'origine dans le navigateur.

import { invoke } from "@tauri-apps/api/core";

import { setHeading } from "./desk-heading";
import { press } from "./desk-source";
import { $, el, keep, load } from "./dom";
import { locale } from "./i18n";
import { td } from "./i18n-desk";
import type { Article } from "./types";

const SOURCES = ["ecb", "eurostat", "insee", "fed"];
const TOPICS = ["policy", "prices", "activity", "jobs", "finance", "other"];

let source = SOURCES.find((s) => s === load("glaux.press.source")) ?? "";
let topic = TOPICS.find((s) => s === load("glaux.press.topic")) ?? "";

const format = (at: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), options).format(new Date(at * 1000));

function dayName(at: number): string {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at * 1000).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return td().today;
  if (days === 1) return td().yesterday;
  return format(at, { weekday: "long", day: "numeric", month: "long" });
}

/** `short` : version de l'écran « Aujourd'hui », avec la date et sans résumé. */
export function articleItem(article: Article, short = false): HTMLLIElement {
  const texts = td();
  // « 0,3 % » reste sur une seule ligne.
  const link = el("a", "article__title", article.title.replace(/ (?=[%:;?!»])/g, "\u00a0"));
  link.href = article.link;
  link.lang = article.source === "insee" ? "fr" : "en";
  link.rel = "noopener noreferrer";
  link.target = "_blank";
  link.setAttribute("data-tooltip", (short && article.summary) || texts.open);
  // Dans l'app, Rust ouvre le navigateur (seulement pour un lien reçu) ; la démo suit le lien.
  link.addEventListener("click", (event) => {
    event.preventDefault();
    invoke("open_article", { link: article.link }).catch((err) => console.error("Ouverture impossible :", err));
  });
  // Minuit pile en temps universel : la source n'a donné que le jour, pas l'heure.
  const hour = article.at % 86_400 === 0 ? "" : format(article.at, { hour: "2-digit", minute: "2-digit" });
  const when = short ? format(article.at, { day: "numeric", month: "short" }) : hour;
  const content = el("div", "", link, el("span", "soft", short ? texts.sources[article.source] : `${texts.sources[article.source]}, ${texts.topics[article.topic]}`));
  if (!short && article.summary) content.append(el("p", "article__summary", article.summary));
  return el("li", "dated", el("span", "dated__when", when), content);
}

function filters(id: string, label: string, names: Record<string, string>, codes: string[], chosen: string): void {
  const node = $(id);
  if (!node) return;
  node.setAttribute("aria-label", label);
  node.replaceChildren(
    ...["", ...codes].map((code) => {
      const button = el("button", code === chosen ? "is-active" : "", code ? names[code] : td().all);
      button.type = "button";
      button.dataset.value = code;
      button.setAttribute("aria-pressed", String(code === chosen));
      return button;
    }),
  );
}

function render(): void {
  const texts = td();
  const checked = press.value ? `${texts.pressSub} ${texts.pressAt(format(press.value.at, { hour: "2-digit", minute: "2-digit" }))}.` : texts.pressSub;
  setHeading("press", texts.pressTitle, checked);
  filters("press-sources", texts.pressSource, texts.sources, SOURCES, source);
  filters("press-topics", texts.pressTopic, texts.topics, TOPICS, topic);
  const list = $("press-list");
  if (!list) return;
  if (!press.value) {
    list.replaceChildren(el("p", "desk__empty", press.error ? texts.unavailable : texts.loading));
    return;
  }
  const articles = press.value.data.filter((a) => (!source || a.source === source) && (!topic || a.topic === topic));
  const days: { name: string; items: Article[] }[] = [];
  for (const article of articles) {
    const name = dayName(article.at);
    if (days[days.length - 1]?.name !== name) days.push({ name, items: [] });
    days[days.length - 1].items.push(article);
  }
  const sections = days.map(({ name, items }) => el("section", "press__day", el("h2", "", name), el("ul", "list", ...items.map((a) => articleItem(a)))));
  list.replaceChildren(...(sections.length ? sections : [el("p", "desk__empty", texts.pressNone)]));
}

export function loadPress(): void {
  void press.load(render);
  render();
}

export function setupPress(): void {
  const choose = (id: string, change: (value: string) => void) =>
    $(id)?.addEventListener("click", (event) => {
      const button = (event.target as Element | null)?.closest<HTMLElement>("button");
      if (!button) return;
      change(button.dataset.value ?? "");
      keep("glaux.press.source", source);
      keep("glaux.press.topic", topic);
      render();
      $("press-list")?.scrollTo(0, 0);
    });
  choose("press-sources", (value) => (source = value));
  choose("press-topics", (value) => (topic = value));
}
