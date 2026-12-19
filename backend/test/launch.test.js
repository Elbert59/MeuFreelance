// Página oficial de lançamento: honestidade e estrutura para o backend.
// Garante que a página servida (index.html da raiz) não voltou a ser demo,
// não coleta documento/senha/pagamento e aponta para os contatos oficiais.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

test("página oficial: lançamento em Maringá, sem demo nem simulação", () => {
  const html = read("index.html");
  assert.match(html, /Maringá\/PR/);
  assert.match(html, /Freelancer recebe 100% da diária/);
  assert.match(html, /https:\/\/wa\.me\/5544988553012/);
  assert.match(html, /elbertfigueiredo59@gmail\.com/);
  assert.match(html, /connect-src 'none'/);
  for (const forbidden of [/demonstra/i, /simulad/i, /prot[óo]tipo/i, /fict[íi]ci/i, /\bdemo\b/i, /escrow/i, /Demo@/]) {
    assert.doesNotMatch(html, forbidden, `página oficial não pode conter ${forbidden}`);
  }
  // Sem cadastro/login/pagamento exposto na página oficial.
  assert.doesNotMatch(html, /type="password"/);
  assert.doesNotMatch(html, /Entrar como empresa|Entrar como freelancer/);
});

test("configuração única: modo lançamento, sem backend, flags desligadas", () => {
  const window = {};
  vm.runInNewContext(read("frontend/config.js"), { window });
  const config = window.MEU_FREE_CONFIG;
  assert.equal(config.mode, "lancamento");
  assert.equal(config.apiBaseUrl, "");
  assert.equal(config.city, "Maringá");
  assert.equal(config.state, "PR");
  assert.equal(config.contacts.whatsappNumber, "5544988553012");
  assert.equal(config.contacts.email, "elbertfigueiredo59@gmail.com");
  assert.deepEqual(
    { ...config.features },
    { cadastro: false, pagamentos: false, appInterno: false },
  );
});

test("cliente de API isolado: só origem segura e erro claro sem backend", async () => {
  const window = {};
  vm.runInNewContext(read("frontend/api-client.js"), { window });
  const { createClient, validBase } = window.MeuFreeApi;
  assert.equal(validBase("https://api.exemplo.com.br"), "https://api.exemplo.com.br");
  assert.equal(validBase("http://localhost:3333"), "http://localhost:3333");
  assert.equal(validBase("http://terceiro.exemplo.com"), "");
  assert.equal(validBase("javascript:alert(1)"), "");
  const offline = createClient({ apiBaseUrl: "" });
  await assert.rejects(() => offline.request("/api/health"), /Backend ainda não conectado/);
});

test("lançamento: CTAs abrem WhatsApp com mensagem por perfil e cidade", () => {
  const elements = {};
  const makeEl = (id) => (elements[id] ||= {
    id, innerHTML: "", textContent: "", value: "", href: "", placeholder: "",
    classList: { toggle() {} }, addEventListener() {}, dataset: {},
  });
  const perfilButtons = ["empresa", "freelancer"].map((perfil) => ({
    dataset: { perfil }, classList: { toggle() {} }, addEventListener() {},
  }));
  const app = makeEl("app");
  app.querySelectorAll = () => perfilButtons;
  const document = { getElementById: (id) => makeEl(id) };
  const window = {};
  vm.runInNewContext(read("frontend/config.js"), { window });
  vm.runInNewContext(read("frontend/launch.js"), { window, document });
  assert.match(app.innerHTML, /Quero contratar/);
  assert.match(app.innerHTML, /Quero trabalhar/);
  assert.match(app.innerHTML, /Lista de interesse/);
  assert.match(app.innerHTML, /nada é enviado para servidor nenhum/);
  const hrefs = [...app.innerHTML.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
  assert.ok(hrefs.some((h) => h.includes("5544988553012") && h.includes("empresa") && h.includes("Maringá/PR")));
  assert.ok(hrefs.some((h) => h.includes("5544988553012") && h.includes("freelancer") && h.includes("Maringá/PR")));
  assert.doesNotMatch(app.innerHTML, /type="password"|CPF|CNPJ[^<]*<input/);
});
