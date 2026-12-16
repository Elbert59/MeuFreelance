import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
const { server } = await import("../src/server.js");
const { isValidCPF, isValidCNPJ } = await import("../src/validation.js");

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const login = async (email) => (await call("/api/auth/login", { method: "POST", body: { email, password: "Demo@12345" } })).data;

test("validação CPF/CNPJ (dígitos verificadores)", () => {
  assert.equal(isValidCPF("529.982.247-25"), true);
  assert.equal(isValidCPF("111.111.111-11"), false);
  assert.equal(isValidCNPJ("11.222.333/0001-81"), true);
  assert.equal(isValidCNPJ("11.222.333/0001-82"), false);
});

test("empresa com CPF é recusada; freelancer com CNPJ é aceito", async () => {
  const bad = await call("/api/auth/register", { method: "POST", body: { role: "empresa", name: "X Ltda", email: "x@x.com", password: "SenhaForte123", document: "52998224725" } });
  assert.equal(bad.status, 400);
  const ok = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "MEI Teste", email: "mei@teste.com", password: "SenhaForte123", document: "11222333000181" } });
  // CNPJ já usado pela empresa demo -> conflito (documento único), não erro de formato.
  assert.equal(ok.status, 409);
});

test("fluxo completo: vaga -> candidatura -> aceite/escrow -> QR uso único -> conclusão/pagamento", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  assert.ok(empresa.token && freelancer.token);

  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Teste QR", category: "Tecnologia", location: "SP", description: "Serviço de teste", budgetCents: 50000 } });
  assert.equal(job.status, 201);

  // Empresa não pode se candidatar (RBAC).
  const forbidden = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: empresa.token, body: {} });
  assert.equal(forbidden.status, 403);

  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: { message: "Posso fazer" } });
  assert.equal(app.status, 201);

  const accepted = await call(`/api/applications/${app.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);
  const contract = accepted.data.contract;
  assert.equal(contract.status, "aguardando_checkin");
  assert.equal(contract.payment.status, "retido_escrow_simulado");

  // Concluir antes do check-in deve falhar.
  const early = await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: empresa.token });
  assert.equal(early.status, 409);

  const qr = await call(`/api/contracts/${contract.id}/checkin-token`, { method: "POST", token: empresa.token });
  assert.equal(qr.status, 200);
  assert.match(qr.data.qrSvg, /<svg/);

  // Empresa não faz check-in no lugar do freelancer.
  const wrongRole = await call("/api/checkin", { method: "POST", token: empresa.token, body: { token: qr.data.token } });
  assert.equal(wrongRole.status, 403);

  const checkin = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: qr.data.token } });
  assert.equal(checkin.status, 200);
  assert.equal(checkin.data.contract.status, "em_execucao");

  // Anti-replay: o mesmo QR não funciona duas vezes.
  const replay = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: qr.data.token } });
  assert.equal(replay.status, 409);

  const done = await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: empresa.token });
  assert.equal(done.status, 200);
  assert.equal(done.data.contract.status, "concluido");
  assert.equal(done.data.contract.payment.status, "liberado_simulado");
});

test("mensagens entre empresa e freelancer", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const sent = await call("/api/messages", { method: "POST", token: freelancer.token, body: { toUserId: empresa.user.id, body: "Olá, chego às 9h." } });
  assert.equal(sent.status, 201);
  const inbox = await call("/api/messages", { token: empresa.token });
  assert.ok(inbox.data.messages.some((m) => m.body.includes("chego às 9h")));
});

test.after(() => server.close());
