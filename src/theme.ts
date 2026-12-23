// Version sombre (par défaut) ou claire de Glaux : le même choix pour le panneau et la fenêtre,
// retenu d'une fois sur l'autre. Les images exportées restent sombres.

export type Theme = "dark" | "light";

const KEY = "glaux.theme";

export function theme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function apply(): void {
  document.documentElement.dataset.theme = theme();
}

export function setTheme(next: Theme): void {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Stockage indisponible : le choix vaut pour cette fenêtre.
  }
  document.documentElement.dataset.theme = next;
}

/** À appeler au démarrage. Un choix fait dans l'autre fenêtre s'applique aussi ici. */
export function setupTheme(): void {
  apply();
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) apply();
  });
}
