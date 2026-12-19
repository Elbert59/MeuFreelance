// Testes de segurança (auditoria 2026-12-18): autenticação sem enumeração,
// IDOR, validação estrita, payload/JSON, headers/CORS, token revogável,
// mensagens só com vínculo, check-in anti-replay/força bruta e travas de
// produção (seed demo e APP_SECRET). Processo próprio: rate-limits frescos.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
const { server } = await import("../src/server.js");
const { issueToken } = await import("../src/security.js");

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (path, { method = "GET", token, body, rawBody, contentType = "application/json", headers = {} } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": contentType, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: rawBody !== undefined ? rawBody : body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, data: await res.json().catch(() => ({})) };
};
test.after(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
});
// Cache das contas demo: o rate-limit de login é proteção real e a suíte não
// deve estourá-lo só por repetir o mesmo login em vários testes.
const loginCache = new Map();
const login = async (email, password = "Demo@12345") => {
  const key = email + ":" + password;
  if (!loginCache.has(key))
    loginCache.set(key, (await call("/api/auth/login", { method: "POST", body: { email, password } })).data);
  return loginCache.get(key);
};

test("login não enumera usuário: mesma resposta para e-mail inexistente e senha errada", async () => {
  const unknown = await call("/api/auth/login", { method: "POST", body: { email: "ninguem@teste.com", password: "SenhaForte123" } });
  const wrong = await call("/api/auth/login", { method: "POST", body: { email: "empresa@demo.com", password: "SenhaErrada123" } });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.data.error, wrong.data.error);
  // Senha gigante / tipo errado: recusada sem custo de hash descontrolado.
  const huge = await call("/api/auth/login", { method: "POST", body: { email: "empresa@demo.com", password: "A1a".repeat(200) } });
  assert.equal(huge.status, 401);
  const typed = await call("/api/auth/login", { method: "POST", body: { email: { $ne: null }, password: ["x"] } });
  assert.equal(typed.status, 401);
});

test("cadastro duplicado é genérico e validação é estrita (tipo/tamanho)", async () => {
  const dupEmail = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "Cópia Teste", email: "empresa@demo.com", password: "SenhaForte123", document: "11144477735" } });
  const dupDoc = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "Cópia Teste", email: "copia@teste.com", password: "SenhaForte123", document: "52998224725" } });
  assert.equal(dupEmail.status, 409);
  assert.equal(dupDoc.status, 409);
  assert.equal(dupEmail.data.error, dupDoc.data.error); // não diz o que já existe
  const longName = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "N".repeat(121), email: "longo@teste.com", password: "SenhaForte123", document: "11144477735" } });
  assert.equal(longName.status, 400);
  const objectName = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: { toString: "x" }, email: "obj@teste.com", password: "SenhaForte123", document: "11144477735" } });
  assert.equal(objectName.status, 400);
  const longPassword = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "Senha Longa", email: "senha@teste.com", password: "Aa1" + "x".repeat(200), document: "11144477735" } });
  assert.equal(longPassword.status, 400);
});

test("headers de segurança, CORS restrito, método e content-type", async () => {
  const health = await call("/api/health", { headers: { Origin: "https://site-malicioso.example" } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.match(health.headers.get("content-security-policy"), /default-src 'none'/);
  assert.equal(health.headers.get("access-control-allow-origin"), null); // origem fora da lista
  const allowed = await call("/api/health", { headers: { Origin: "http://localhost:5173" } });
  assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:5173");
  const del = await call("/api/jobs", { method: "DELETE" });
  assert.equal(del.status, 405);
  const form = await call("/api/auth/login", { method: "POST", rawBody: "email=a@b.com&password=x", contentType: "application/x-www-form-urlencoded" });
  assert.equal(form.status, 415);
});

test("payload gigante, JSON malformado, array e prototype pollution são recusados", async () => {
  const huge = await call("/api/auth/login", { method: "POST", rawBody: JSON.stringify({ email: "a@b.com", password: "x".repeat(20000) }) });
  assert.equal(huge.status, 413);
  const malformed = await call("/api/auth/login", { method: "POST", rawBody: "{invalido" });
  assert.equal(malformed.status, 400);
  const array = await call("/api/auth/login", { method: "POST", rawBody: "[1,2,3]" });
  assert.equal(array.status, 400);
  const proto = await call("/api/auth/login", { method: "POST", rawBody: '{"__proto__":{"polluted":true},"email":"a@b.com","password":"SenhaForte123"}' });
  assert.equal(proto.status, 400);
  assert.equal({}.polluted, undefined);
});

test("token adulterado/expirado recusado; logout revoga todos os tokens", async () => {
  const empresa = await login("empresa@demo.com");
  const tampered = empresa.token.slice(0, -2) + (empresa.token.endsWith("aa") ? "bb" : "aa");
  assert.equal((await call("/api/me", { token: tampered })).status, 401);
  const expired = issueToken({ sub: empresa.user.id, role: "empresa", tv: 0 }, -10);
  assert.equal((await call("/api/me", { token: expired })).status, 401);
  const checkinAsAuth = issueToken({ purpose: "checkin", contractId: "x", freelancerId: empresa.user.id, nonce: "n" }, 300);
  assert.equal((await call("/api/me", { token: checkinAsAuth })).status, 401);

  const novo = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "Sai e Volta", email: "sai@teste.com", password: "SenhaForte123", document: "11144477735" } });
  assert.equal(novo.status, 201);
  assert.equal((await call("/api/me", { token: novo.data.token })).status, 200);
  assert.equal((await call("/api/auth/logout", { method: "POST", token: novo.data.token })).status, 200);
  assert.equal((await call("/api/me", { token: novo.data.token })).status, 401); // revogado
  const again = await login("sai@teste.com", "SenhaForte123");
  assert.ok(again.token);
  assert.equal((await call("/api/me", { token: again.token })).status, 200);
});

test("IDOR: terceiro não acessa nem altera vaga, candidatura, contrato ou QR alheios", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const outra = await call("/api/auth/register", { method: "POST", body: { role: "empresa", name: "Outra Empresa Segura", email: "outra.segura@empresa.com", password: "SenhaForte123", document: "04252011000110" } });
  assert.equal(outra.status, 201);
  const outraToken = outra.data.token;

  const created = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Vaga IDOR", category: "Tecnologia", location: "SP", description: "Teste de IDOR", budgetCents: 50000, serviceContractAccepted: true, serviceContractVersion: "v1" } });
  assert.equal(created.status, 201);
  const jobId = created.data.job.id;
  assert.equal((await call(`/api/jobs/${jobId}/pay-simulated`, { method: "POST", token: outraToken })).status, 404);
  assert.equal((await call(`/api/jobs/${jobId}/cancel`, { method: "POST", token: outraToken })).status, 404);
  assert.equal((await call(`/api/jobs/${jobId}/pay-simulated`, { method: "POST", token: empresa.token })).status, 200);

  const app = await call(`/api/jobs/${jobId}/apply`, { method: "POST", token: freelancer.token, body: { message: "Eu faço", serviceContractAccepted: true, serviceContractVersion: "v1" } });
  assert.equal(app.status, 201);
  const appId = app.data.application.id;
  assert.equal((await call(`/api/applications/${appId}/accept`, { method: "POST", token: outraToken })).status, 404);
  assert.equal((await call(`/api/applications/${appId}/reject`, { method: "POST", token: outraToken, body: { reason: "Outro motivo" } })).status, 404);
  const accepted = await call(`/api/applications/${appId}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);
  const contractId = accepted.data.contract.id;
  assert.equal((await call(`/api/contracts/${contractId}/checkin-token`, { method: "POST", token: outraToken })).status, 404);
  assert.equal((await call(`/api/contracts/${contractId}/cancel`, { method: "POST", token: outraToken })).status, 404);
  assert.equal((await call(`/api/contracts/${contractId}/complete`, { method: "POST", token: outraToken })).status, 404);
  const contractsOutra = await call("/api/contracts", { token: outraToken });
  assert.ok(!contractsOutra.data.contracts.some((c) => c.id === contractId));
  const walletOutra = await call("/api/wallet", { token: outraToken });
  assert.equal(walletOutra.data.balances.heldCents, 0);
});

test("mensagens só com vínculo (anti-spam/golpe) e validação de vaga", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const estranho = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "Estranho Sem Vinculo", email: "estranho@teste.com", password: "SenhaForte123", document: "39053344705" } });
  assert.equal(estranho.status, 201);
  const blocked = await call("/api/messages", { method: "POST", token: estranho.data.token, body: { toUserId: empresa.user.id, body: "Paga uma taxa por fora aqui" } });
  assert.equal(blocked.status, 403);
  // Com candidatura, a conversa abre para os dois lados.
  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Vaga conversa", category: "Design", location: "Remoto", description: "Teste de conversa", budgetCents: 30000, serviceContractAccepted: true, serviceContractVersion: "v1" } });
  await call(`/api/jobs/${job.data.job.id}/pay-simulated`, { method: "POST", token: empresa.token });
  assert.equal((await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: estranho.data.token, body: { message: "Interesse", serviceContractAccepted: true, serviceContractVersion: "v1" } })).status, 201);
  const allowed = await call("/api/messages", { method: "POST", token: estranho.data.token, body: { toUserId: empresa.user.id, body: "Olá, me candidatei." } });
  assert.equal(allowed.status, 201);
  const tooLong = await call("/api/messages", { method: "POST", token: freelancer.token, body: { toUserId: empresa.user.id, body: "x".repeat(2001) } });
  assert.equal(tooLong.status, 400);

  const badJob = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "x".repeat(121), category: "Design", location: "Remoto", description: "Teste", budgetCents: 30000 } });
  assert.equal(badJob.status, 400);
  const richJob = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Diária absurda", category: "Design", location: "Remoto", description: "Teste", budgetCents: 999999999 } });
  assert.equal(richJob.status, 400);
  const objectJob = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: { x: 1 }, category: "Design", location: "Remoto", description: "Teste", budgetCents: 30000 } });
  assert.equal(objectJob.status, 400);
});

test("listagem pública não vaza código de pagamento, documento, e-mail nem hash", async () => {
  const publicJobs = await call("/api/jobs");
  assert.equal(publicJobs.status, 200);
  const raw = JSON.stringify(publicJobs.data);
  assert.ok(!raw.includes("simulatedPixCode"));
  assert.ok(!raw.includes("SIMULADO-MEU-FREE"));
  assert.ok(!raw.includes("passwordHash"));
  assert.ok(!raw.includes("11222333000181"));
  assert.ok(!raw.includes("empresa@demo.com"));
});

test("check-in: código novo invalida o anterior, replay recusado e força bruta limitada", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Vaga QR seguro", category: "Tecnologia", location: "SP", description: "Teste QR", budgetCents: 40000, serviceContractAccepted: true, serviceContractVersion: "v1" } });
  assert.equal(job.status, 201, JSON.stringify(job.data));
  assert.equal((await call(`/api/jobs/${job.data.job.id}/pay-simulated`, { method: "POST", token: empresa.token })).status, 200);
  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: { message: "Vou", serviceContractAccepted: true, serviceContractVersion: "v1" } });
  assert.equal(app.status, 201, JSON.stringify(app.data));
  const accepted = await call(`/api/applications/${app.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.data));
  const contractId = accepted.data.contract.id;
  const first = await call(`/api/contracts/${contractId}/checkin-token`, { method: "POST", token: empresa.token });
  const second = await call(`/api/contracts/${contractId}/checkin-token`, { method: "POST", token: empresa.token });
  const oldCode = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: first.data.token } });
  assert.equal(oldCode.status, 400); // invalidado ao gerar o novo
  const ok = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: second.data.token } });
  assert.equal(ok.status, 200);
  const replay = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: second.data.token } });
  assert.equal(replay.status, 409);
  // Força bruta: tentativas repetidas batem no rate-limit (429).
  let limited = false;
  for (let i = 0; i < 25 && !limited; i++) {
    const attempt = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: "MF-invalido-" + i } });
    if (attempt.status === 429) limited = true;
  }
  assert.equal(limited, true);
});

test("XSS: escape do frontend neutraliza HTML em dados de usuário", () => {
  const appJs = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../frontend/app.js"), "utf8");
  const escLine = appJs.match(/const esc = .*;/)[0];
  const esc = new Function(`${escLine}; return esc;`)();
  const payload = `<script>alert(1)</script><img src=x onerror="alert(2)">`;
  const out = esc(payload);
  assert.ok(!out.includes("<script>"));
  assert.ok(!out.includes("<img"));
  assert.ok(out.includes("&lt;script&gt;"));
  // Foto só aceita data URL de imagem (sem javascript:/http externo).
  const safeLines = appJs.split("\n").filter((line) => line.includes("safePhoto") || line.includes("data:image"));
  const safeLine = safeLines.slice(0, 2).join("\n");
  const safePhoto = new Function(`${safeLine}; return safePhoto;`)();
  assert.equal(safePhoto("javascript:alert(1)"), null);
  assert.equal(safePhoto("https://malicioso.example/x.png"), null);
  assert.ok(safePhoto("data:image/png;base64,iVBORw0KGgo="));
});

test("produção: seed demo desligado e APP_SECRET forte obrigatório", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const run = (env, code) => execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: root, env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
  const prodUsers = run(
    { NODE_ENV: "production", APP_SECRET: "x".repeat(40) },
    `const { db, seedEnabled } = await import("./backend/src/store.js"); console.log(seedEnabled, db.users.size);`,
  );
  assert.match(prodUsers, /false 0/);
  const noSeed = run(
    { NODE_ENV: "development", SEED_DEMO: "false" },
    `const { db, seedEnabled } = await import("./backend/src/store.js"); console.log(seedEnabled, db.users.size);`,
  );
  assert.match(noSeed, /false 0/);
  assert.throws(() => run(
    { NODE_ENV: "production", APP_SECRET: "" },
    `await import("./backend/src/security.js");`,
  ));
  assert.throws(() => run(
    { NODE_ENV: "production", APP_SECRET: "curto" },
    `await import("./backend/src/security.js");`,
  ));
  assert.throws(() => run(
    { NODE_ENV: "production", APP_SECRET: "troque-por-um-segredo-longo-e-aleatorio" },
    `await import("./backend/src/security.js");`,
  ));
});
