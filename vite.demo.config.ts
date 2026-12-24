// Démo web de la fenêtre « Conjoncture » : desk.html et src/desk.ts, avec src/demo/ à la place de
// Tauri. Résultat dans docs/demo/ (GitHub Pages). Lancé par demo.command.
import { renameSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const BANNER = `<div class="demo">
      <span class="demo__text" id="demo-text"></span>
      <a class="demo__download" id="demo-download" href="../"></a>
      <a id="demo-method" href="../methodologie.html"></a>
      <button type="button" id="demo-lang" aria-label="Changer de langue / Change language"></button>
    </div>
    `;

/** Aperçu affiché quand la démo est partagée (LinkedIn, messages). */
const PREVIEW = `<meta property="og:title" content="Glaux, la démo dans le navigateur" />
    <meta property="og:description" content="La conjoncture de la zone euro, avec les données officielles de la BCE et d'Eurostat. Sans rien installer." />
    <meta property="og:image" content="https://hugogodart.github.io/glaux/remonter-le-temps.png" />
    <meta property="og:url" content="https://hugogodart.github.io/glaux/demo/" />`;

/** Page de l'app, plus le bandeau et le script de la démo ; renommée index.html. */
function demoPage(): Plugin {
  return {
    name: "page-de-la-demo",
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html
          .replace("/src/desk.ts", "/src/demo/main.ts")
          .replace("</head>", `  <link rel="stylesheet" href="/src/demo/demo.css" />\n    ${PREVIEW}\n  </head>`)
          .replace('href="data:,"', 'type="image/png" href="../favicon.png"')
          .replace('<main class="desk">', `${BANNER}<main class="desk">`),
    },
    closeBundle: () => renameSync("docs/demo/desk.html", "docs/demo/index.html"),
  };
}

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [demoPage()],
  resolve: {
    alias: {
      "@tauri-apps/api/core": resolve("src/demo/core.ts"),
      "@tauri-apps/api/event": resolve("src/demo/event.ts"),
    },
  },
  build: {
    outDir: "docs/demo",
    emptyOutDir: false, // garde donnees.json
    target: ["safari16", "chrome110", "firefox115"],
    rollupOptions: {
      input: "desk.html",
      output: { entryFileNames: "demo.js", chunkFileNames: "demo-[name].js", assetFileNames: "demo[extname]" },
    },
  },
});
