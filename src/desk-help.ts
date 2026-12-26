// « Comprendre » : volet à droite de l'écran. D'abord ce qui concerne l'écran affiché, puis tous les
// sujets ; une recherche par mots, sans accents ni ordre. Tout est écrit d'avance (help-topics.ts) :
// aucune requête, aucune IA. Seul chiffre vivant : le dernier de l'écran Aujourd'hui.

import { todayFigure } from "./desk-today";
import { $, el, setText } from "./dom";
import { lang } from "./i18n";
import { td } from "./i18n-desk";
import { TOPICS, type Topic } from "./help-topics";

/** Résultats d'une recherche montrés au plus. */
const FOUND = 6;
/** Mots trop courants pour aider à choisir une réponse. */
const EMPTY_WORDS = new Set(
  ("a au aux avec c ca ce ces cest comment d dans de des du elle en est et il je l la le les ma mes mon ne on ou par pas pour " +
    "pourquoi qu quand que quel quelle quelles quels qui quoi s sa se ses son sont sur t te tu un une veut dire calcul calcule " +
    "calculee calculer an and are as at by do does for how i in is it mean my of or the this to what when why with calculated work worked out").split(" "),
);

let screen = "today";
let openScreen: (name: string) => void = () => undefined;
/** Sujet déplié ; null : aucun. */
let unfolded: string | null = null;
let lastFocus: HTMLElement | null = null;

const plain = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9*]+/g, " ").trim();

/** « 2 % », « détail ? » et « rien ne change » : pas de retour à la ligne avant le signe. */
const tight = (text: string) => text.replace(/ (?=[%?!:;€»])/g, "\u00a0").replace(/« /g, "«\u00a0");
function textOf(topic: Topic): [question: string, answer: string, formula: string] {
  const [question, answer, formula = ""] = topic[lang()];
  return [tight(question), tight(answer), tight(formula)];
}

/** Un même mot au pluriel ou au féminin compte : on compare le début des mots. */
function matches(word: string, query: string): boolean {
  if (word === query) return true;
  if (query.length < 3) return false;
  const stem = query.length > 5 ? query.slice(0, query.length - 2) : query;
  return word.startsWith(stem);
}

/** Sujets qui répondent à une recherche, du meilleur au moins bon. */
export function search(text: string): Topic[] {
  const words = plain(text).split(" ").filter(Boolean);
  const useful = words.filter((word) => !EMPTY_WORDS.has(word));
  if (useful.length === 0) return [];
  const scored = TOPICS.map((topic) => {
    const [question, answer, formula] = textOf(topic);
    const [first, keys, body] = [question, topic.words, `${answer} ${formula}`].map((t) => plain(t).split(" "));
    let score = 0;
    let known = 0;
    for (const query of useful) {
      const has = (list: string[]) => list.some((word) => matches(word, query));
      // Les deux premiers mots-clés d'un sujet sont son nom.
      const points = Math.max(has(first) ? 5 : 0, has(keys.slice(0, 2)) ? 6 : has(keys) ? 4 : 0, has(body) ? 1 : 0);
      score += points;
      if (points > 0) known += 1;
    }
    // Un sujet qui connaît tous les mots passe devant ; à égalité, celui de l'écran affiché.
    return { topic, score: score * (known / useful.length) + (topic.screens.includes(screen) ? 0.5 : 0), known };
  });
  const best = Math.max(...scored.map(({ score }) => score));
  return scored
    .filter(({ score, known }) => known > 0 && score >= best * 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, FOUND)
    .map(({ topic }) => topic);
}

function answerOf(topic: Topic): HTMLElement {
  const texts = td();
  const [, answer, formula] = textOf(topic);
  const box = el("div", "help__answer", el("p", "", answer));
  if (formula) box.append(el("p", "help__formula", formula));
  const figure = topic.figure && todayFigure(topic.figure);
  if (figure) box.append(el("p", "help__now", el("b", "", texts.helpNow), ` ${texts.helpFigure(figure.name, figure.value, figure.date, figure.share)}`));
  // Le tableau et la fiche sont un même écran.
  const [home] = topic.screens;
  if (!topic.screens.includes(screen === "sheet" ? "map" : screen)) {
    const button = el("button", "more", texts.helpOpen(texts.screens[home]));
    button.type = "button";
    button.addEventListener("click", () => openScreen(home));
    box.append(button);
  }
  return box;
}

function itemOf(topic: Topic): HTMLElement {
  const [question] = textOf(topic);
  const button = el("button", "help__question", question);
  button.type = "button";
  const isOpen = unfolded === topic.id;
  button.setAttribute("aria-expanded", String(isOpen));
  button.dataset.topic = topic.id;
  return el("li", "", button, ...(isOpen ? [answerOf(topic)] : []));
}

const listOf = (title: string, topics: Topic[]) => [el("h3", "", title), el("ul", "help__list", ...topics.map(itemOf))];

const query = () => ($("help-search") as HTMLInputElement | null)?.value ?? "";

function render(): void {
  const body = $("help-body");
  if (!body || $("desk-help")?.hasAttribute("hidden")) return;
  const texts = td();
  setText("help-title", texts.helpTitle);
  const input = $("help-search") as HTMLInputElement | null;
  if (input) {
    input.placeholder = texts.helpPlaceholder;
    input.setAttribute("aria-label", texts.helpPlaceholder);
  }
  $("help-close")?.setAttribute("aria-label", texts.helpClose);
  if (query().trim()) {
    const found = search(query());
    body.replaceChildren(...(found.length ? listOf(texts.helpFound(found.length), found) : [el("p", "soft", texts.helpNothing)]));
    return;
  }
  const here = screen === "sheet" ? "map" : screen;
  const own = TOPICS.filter(({ screens }) => screens.includes(here));
  const others = TOPICS.filter((topic) => !own.includes(topic));
  body.replaceChildren(...listOf(texts.helpHere(texts.screens[screen]), own), ...listOf(texts.helpAll, others));
}

/** Écran affiché : ses sujets passent en tête. */
export function helpFor(name: string): void {
  if (screen !== name) {
    screen = name;
    if (!query().trim()) unfolded = null;
  }
  render();
}

export function openHelp(): void {
  const panel = $("desk-help");
  if (!panel) return;
  if (panel.hasAttribute("hidden")) lastFocus = document.activeElement as HTMLElement | null;
  panel.removeAttribute("hidden");
  $("desk-understand")?.setAttribute("aria-expanded", "true");
  render();
  $("help-search")?.focus();
}

export function closeHelp(): void {
  $("desk-help")?.setAttribute("hidden", "");
  $("desk-understand")?.setAttribute("aria-expanded", "false");
  lastFocus?.focus();
  lastFocus = null;
}

export function setupHelp(open: (name: string) => void): void {
  openScreen = open;
  $("desk-understand")?.addEventListener("click", () => ($("desk-help")?.hasAttribute("hidden") ? openHelp() : closeHelp()));
  $("help-close")?.addEventListener("click", closeHelp);
  $("help-search")?.addEventListener("input", () => {
    // La meilleure réponse s'ouvre toute seule.
    unfolded = query().trim() ? (search(query())[0]?.id ?? null) : null;
    render();
    $("help-body")?.scrollTo(0, 0);
  });
  $("help-body")?.addEventListener("click", (event) => {
    const id = (event.target as Element | null)?.closest<HTMLElement>("[data-topic]")?.dataset.topic;
    if (!id) return;
    unfolded = unfolded === id ? null : id;
    render();
    $("help-body")?.querySelector<HTMLElement>(`[data-topic="${id}"]`)?.focus();
  });
  $("desk-help")?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeHelp();
  });
}
