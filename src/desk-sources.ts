// Écran « Sources et contrôles » : d'où viennent les chiffres, ce qui a été vérifié, et les limites.
// Le détail de chaque série est sur la page Méthodologie du site.

import { setHeading } from "./desk-heading";
import { $, el, setText } from "./dom";
import { td } from "./i18n-desk";

export function loadSources(): void {
  const texts = td();
  setHeading("sources", texts.sourcesTitle);
  const cells = (row: string[]) => [el("th", "", row[0]), ...row.slice(1).map((text) => el("td", "", text))];
  $("sources-table")?.replaceChildren(
    el("thead", "", el("tr", "", ...texts.sourcesHead.map((name) => el("th", "", name)))),
    el("tbody", "", ...texts.sourcesRows.map((row) => el("tr", "", ...cells(row)))),
  );
  const list = (id: string, rows: string[][]) =>
    $(id)?.replaceChildren(...rows.map(([title, text]) => el("li", "", el("b", "", title), el("span", "", text))));
  setText("sources-checks-title", texts.checks);
  list("sources-checks", texts.checksRows);
  setText("sources-limits-title", texts.limits);
  list("sources-limits", texts.limitsRows);
  setText("sources-advice", texts.notAdvice);
}
