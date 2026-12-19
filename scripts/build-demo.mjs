// Gera a demo DE DESENVOLVIMENTO em arquivo único a partir do app interno:
//   frontend/app.html (casca) + frontend/styles.css + frontend/config.js
//   + frontend/api-client.js + frontend/demo-mock.js + frontend/app.js
// Saídas idênticas (não edite à mão; edite as fontes e rode de novo):
//   frontend/demo.html
//   ../meu-free-demo.html (cópia para abrir/compartilhar fora do projeto)
//
// ATENÇÃO: a demo NÃO é mais a página pública. O index.html da raiz é a
// página oficial de lançamento (scripts/build-official.mjs). A demo fica no
// repositório só como referência de desenvolvimento/teste de fluxo.
// Uso: npm run build:demo (idempotente)
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

const [shell, css, config, apiClient, mock, app] = await Promise.all([
  read("frontend/app.html"),
  read("frontend/styles.css"),
  read("frontend/config.js"),
  read("frontend/api-client.js"),
  read("frontend/demo-mock.js"),
  read("frontend/app.js"),
]);

for (const [name, code] of [["config.js", config], ["api-client.js", apiClient], ["demo-mock.js", mock], ["app.js", app]]) {
  if (code.includes("</script")) throw new Error(`${name} contém </script> e quebraria o arquivo único.`);
}
if (css.includes("</style")) throw new Error("styles.css contém </style> e quebraria o arquivo único.");

const CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' http://localhost:3333 http://127.0.0.1:3333; object-src 'none'; base-uri 'none'; form-action 'self'" />`;
// Demo em arquivo único: scripts/estilos são os do próprio arquivo e NENHUMA
// conexão de rede é permitida (connect-src 'none') — nada sai do navegador.
const DEMO_CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" />`;
const CSS_TAG = '<link rel="stylesheet" href="styles.css" />';
const CONFIG_TAG = '<script src="config.js"></script>';
const API_TAG = '<script src="api-client.js"></script>';
const APP_TAG = '<script src="app.js"></script>';
const FOOTER = "Meu Free · protótipo · pagamentos simulados · não use dados reais";
for (const [label, needle] of [["CSP", CSP_TAG], ["link do CSS", CSS_TAG], ["script de config", CONFIG_TAG], ["script do cliente de API", API_TAG], ["script do app", APP_TAG], ["rodapé", FOOTER]]) {
  if (!shell.includes(needle)) throw new Error(`Casca frontend/app.html sem o marcador esperado (${label}). Build abortado sem gerar nada.`);
}

const demo = shell
  .replace(CSP_TAG, DEMO_CSP_TAG)
  .replace(CSS_TAG, `<style>\n${css}</style>`)
  .replace(FOOTER, "Meu Free · demonstração de desenvolvimento · pagamentos simulados · não use dados reais")
  .replace(CONFIG_TAG, `<script>window.__MEU_FREE_DEMO__ = true;</script>\n  <script>\n${config}</script>`)
  .replace(API_TAG, `<script>\n${apiClient}</script>`)
  .replace(APP_TAG, [
    `<script>\n${mock}</script>`,
    `<script>\n${app}</script>`,
  ].join("\n  "));

const outputs = ["frontend/demo.html", "../meu-free-demo.html"];
for (const out of outputs) await writeFile(join(root, out), demo);

const md5 = createHash("md5").update(demo).digest("hex");
console.log(`Demo de desenvolvimento gerada (${demo.split("\n").length - 1} linhas, md5 ${md5}):`);
for (const out of outputs) console.log(`  - ${out}`);
