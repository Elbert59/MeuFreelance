// Gera a PÁGINA OFICIAL de lançamento em arquivo único a partir da fonte:
//   frontend/index.html (casca) + frontend/styles.css
//   + frontend/config.js + frontend/launch.js
// Saída: index.html (raiz — é o que o GitHub Pages serve).
// O app interno (frontend/app.js) e o mock de desenvolvimento
// (frontend/demo-mock.js) NÃO entram aqui: a página oficial não tem login,
// cadastro, pagamento nem simulação — só apresentação e captação de
// interesse pelos contatos oficiais. Não edite a cópia gerada.
// Uso: npm run build:official (idempotente)
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

const [shell, cssRaw, config, launch] = await Promise.all([
  read("frontend/index.html"),
  read("frontend/styles.css"),
  read("frontend/config.js"),
  read("frontend/launch.js"),
]);
// Comentários do CSS compartilhado falam do app interno; fora da página oficial.
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, "");

for (const [name, code] of [["config.js", config], ["launch.js", launch]]) {
  if (code.includes("</script")) throw new Error(`${name} contém </script> e quebraria o arquivo único.`);
}
if (css.includes("</style")) throw new Error("styles.css contém </style> e quebraria o arquivo único.");

const CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'" />`;
// Arquivo único: scripts/estilos são os do próprio arquivo e NENHUMA conexão
// de rede é permitida. Links wa.me/mailto são navegação do visitante.
const OFFICIAL_CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" />`;
const CSS_TAG = '<link rel="stylesheet" href="styles.css" />';
const CONFIG_TAG = '<script src="config.js"></script>';
const LAUNCH_TAG = '<script src="launch.js"></script>';
for (const [label, needle] of [["CSP", CSP_TAG], ["link do CSS", CSS_TAG], ["script de config", CONFIG_TAG], ["script de lançamento", LAUNCH_TAG]]) {
  if (!shell.includes(needle)) throw new Error(`Casca frontend/index.html sem o marcador esperado (${label}). Build abortado sem gerar nada.`);
}

const official = shell
  .replace(CSP_TAG, OFFICIAL_CSP_TAG)
  .replace(CSS_TAG, `<style>\n${css}</style>`)
  .replace(CONFIG_TAG, `<script>\n${config}</script>`)
  .replace(LAUNCH_TAG, `<script>\n${launch}</script>`);

// Trava de honestidade: nada de demonstração/simulação na página oficial.
const forbidden = [/demonstra/i, /simulad/i, /prot[óo]tipo/i, /fict[íi]ci/i, /\bdemo\b/i, /escrow/i, /Demo@/];
for (const pattern of forbidden) {
  if (pattern.test(official)) {
    throw new Error(`Página oficial contém texto proibido (${pattern}). Build abortado sem gerar nada.`);
  }
}
for (const required of ["Maringá", "https://wa.me/5544988553012", "elbertfigueiredo59@gmail.com"]) {
  if (!official.includes(required)) throw new Error(`Página oficial sem o conteúdo esperado: ${required}`);
}

await writeFile(join(root, "index.html"), official);
const md5 = createHash("md5").update(official).digest("hex");
console.log(`Página oficial gerada (${official.split("\n").length - 1} linhas, md5 ${md5}):`);
console.log("  - index.html");
