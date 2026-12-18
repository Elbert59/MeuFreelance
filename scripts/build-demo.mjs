// Gera a demo em arquivo único a partir da FONTE ÚNICA do frontend:
//   frontend/index.html (casca) + frontend/styles.css + frontend/app.js
//   + frontend/demo-mock.js (mock da API no navegador)
// Saídas idênticas (não edite à mão; edite as fontes e rode de novo):
//   index.html (raiz — é o que o GitHub Pages serve)
//   frontend/demo.html
//   ../meu-free-demo.html (cópia para abrir/compartilhar fora do projeto)
// Uso: npm run build:demo   (idempotente: rodar de novo não muda o resultado)
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

const [shell, css, mock, app] = await Promise.all([
  read("frontend/index.html"),
  read("frontend/styles.css"),
  read("frontend/demo-mock.js"),
  read("frontend/app.js"),
]);

for (const [name, code] of [["demo-mock.js", mock], ["app.js", app]]) {
  if (code.includes("</script")) throw new Error(`${name} contém </script> e quebraria o arquivo único.`);
}
if (css.includes("</style")) throw new Error("styles.css contém </style> e quebraria o arquivo único.");

const CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' http://localhost:3333 http://127.0.0.1:3333; object-src 'none'; base-uri 'none'; form-action 'self'" />`;
// Demo em arquivo único: scripts/estilos são os do próprio arquivo e NENHUMA
// conexão de rede é permitida (connect-src 'none') — nada sai do navegador.
const DEMO_CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" />`;
const CSS_TAG = '<link rel="stylesheet" href="styles.css" />';
const APP_TAG = '<script src="app.js"></script>';
const FOOTER = "Meu Free · protótipo · pagamentos simulados · não use dados reais";
for (const [label, needle] of [["CSP", CSP_TAG], ["link do CSS", CSS_TAG], ["script do app", APP_TAG], ["rodapé", FOOTER]]) {
  if (!shell.includes(needle)) throw new Error(`Casca frontend/index.html sem o marcador esperado (${label}). Build abortado sem gerar nada.`);
}

const demo = shell
  .replace(CSP_TAG, DEMO_CSP_TAG)
  .replace(CSS_TAG, `<style>\n${css}</style>`)
  .replace(FOOTER, "Meu Free · demonstração · pagamentos simulados · não use dados reais")
  .replace(APP_TAG, [
    "<script>window.__MEU_FREE_DEMO__ = true;</script>",
    `<script>\n${mock}</script>`,
    `<script>\n${app}</script>`,
  ].join("\n  "));

const outputs = ["index.html", "frontend/demo.html", "../meu-free-demo.html"];
for (const out of outputs) await writeFile(join(root, out), demo);

const md5 = createHash("md5").update(demo).digest("hex");
console.log(`Demo gerada (${demo.split("\n").length - 1} linhas, md5 ${md5}):`);
for (const out of outputs) console.log(`  - ${out}`);
