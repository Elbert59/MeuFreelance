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
// Tokens reutilizados entre testes: o rate-limit de login (15/min por IP) é
// proteção real da API e não deve ser afrouxado para acomodar a suíte.
const tokenCache = new Map();
const login = async (email) => {
  if (!tokenCache.has(email)) {
    tokenCache.set(email, (await call("/api/auth/login", { method: "POST", body: { email, password: "Demo@12345" } })).data);
  }
  return tokenCache.get(email);
};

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

test("aceite duplo recusado: segunda candidatura da mesma vaga não gera contrato", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const outro = await call("/api/auth/register", { method: "POST", body: { role: "freelancer", name: "Outro Freelancer", email: "outro@teste.com", password: "SenhaForte123", document: "11144477735" } });
  assert.equal(outro.status, 201);

  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Vaga disputa", category: "Tecnologia", location: "SP", description: "Serviço de teste", budgetCents: 40000 } });
  assert.equal(job.status, 201);
  const app1 = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: { message: "Eu faço" } });
  const app2 = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: outro.data.token, body: { message: "Eu também" } });
  assert.equal(app1.status, 201);
  assert.equal(app2.status, 201);

  const accepted = await call(`/api/applications/${app1.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);

  // Segundo aceite na mesma vaga: recusado, sem novo contrato/escrow.
  const second = await call(`/api/applications/${app2.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(second.status, 409);

  const apps = await call("/api/applications", { token: empresa.token });
  const mine = apps.data.applications.filter((a) => a.jobId === job.data.job.id);
  assert.equal(mine.find((a) => a.id === app1.data.application.id).status, "aceita");
  assert.equal(mine.find((a) => a.id === app2.data.application.id).status, "recusada");

  const contracts = await call("/api/contracts", { token: empresa.token });
  assert.equal(contracts.data.contracts.filter((c) => c.jobId === job.data.job.id).length, 1);
});

test("mensagens com leitura: contador de não lidas zera após marcar como lidas", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  await call("/api/messages/read", { method: "POST", token: empresa.token });
  const sent = await call("/api/messages", { method: "POST", token: freelancer.token, body: { toUserId: empresa.user.id, body: "Mensagem para testar leitura." } });
  assert.equal(sent.status, 201);
  assert.equal(sent.data.message.readAt, null);

  const before = await call("/api/dashboard", { token: empresa.token });
  assert.equal(before.data.messages, 1);
  const read = await call("/api/messages/read", { method: "POST", token: empresa.token });
  assert.equal(read.status, 200);
  assert.equal(read.data.unread, 0);
  const after = await call("/api/dashboard", { token: empresa.token });
  assert.equal(after.data.messages, 0);
});

// Fluxo auxiliar: cria vaga, candidatura, aceite, check-in e conclusão.
async function completedContract(empresa, freelancer, budgetCents = 60000) {
  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Serviço paridade", category: "Tecnologia", location: "SP", description: "Teste", budgetCents } });
  assert.equal(job.status, 201);
  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: { message: "Faço" } });
  assert.equal(app.status, 201);
  const accepted = await call(`/api/applications/${app.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);
  const contract = accepted.data.contract;
  const qr = await call(`/api/contracts/${contract.id}/checkin-token`, { method: "POST", token: empresa.token });
  assert.match(qr.data.token, /^MF-/);
  const checkin = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: qr.data.token } });
  assert.equal(checkin.status, 200);
  const done = await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: empresa.token });
  assert.equal(done.status, 200);
  return { job: job.data.job, contract };
}

test("avaliações: válida após conclusão; antes, duplicada e terceiro são recusados", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const terceiro = (await call("/api/auth/login", { method: "POST", body: { email: "outro@teste.com", password: "SenhaForte123" } })).data;
  assert.ok(terceiro.token);

  // Contrato ainda não concluído: avaliação recusada.
  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Avaliação cedo", category: "Design", location: "Remoto", description: "Teste", budgetCents: 30000 } });
  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} });
  const accepted = await call(`/api/applications/${app.data.application.id}/accept`, { method: "POST", token: empresa.token });
  const early = await call("/api/reviews", { method: "POST", token: empresa.token, body: { contractId: accepted.data.contract.id, rating: 5 } });
  assert.equal(early.status, 409);

  const { contract } = await completedContract(empresa, freelancer);

  // Terceiro sem vínculo não avalia (404, sem vazar o contrato).
  const stranger = await call("/api/reviews", { method: "POST", token: terceiro.token, body: { contractId: contract.id, rating: 1 } });
  assert.equal(stranger.status, 404);

  // Nota inválida recusada.
  const badRating = await call("/api/reviews", { method: "POST", token: empresa.token, body: { contractId: contract.id, rating: 9 } });
  assert.equal(badRating.status, 400);

  // Avaliações válidas dos dois lados.
  const byCompany = await call("/api/reviews", { method: "POST", token: empresa.token, body: { contractId: contract.id, rating: 5, comment: "Pontual e caprichoso." } });
  assert.equal(byCompany.status, 201);
  assert.equal(byCompany.data.review.toId, freelancer.user.id);
  const byFreelancer = await call("/api/reviews", { method: "POST", token: freelancer.token, body: { contractId: contract.id, rating: 4, comment: "Empresa organizada." } });
  assert.equal(byFreelancer.status, 201);

  // Duplicada recusada.
  const dup = await call("/api/reviews", { method: "POST", token: empresa.token, body: { contractId: contract.id, rating: 3 } });
  assert.equal(dup.status, 409);

  const mine = await call("/api/reviews", { token: freelancer.token });
  assert.ok(mine.data.received.some((r) => r.contractId === contract.id && r.rating === 5));
  assert.ok(mine.data.given.some((r) => r.contractId === contract.id && r.rating === 4));
  assert.ok(!mine.data.pending.some((p) => p.contractId === contract.id));
});

test("perfil e reputação: documento mascarado e média das avaliações", async () => {
  const freelancer = await login("freelancer@demo.com");
  const profile = await call("/api/profile", { token: freelancer.token });
  assert.equal(profile.status, 200);
  assert.equal(profile.data.user.document, undefined);
  assert.match(profile.data.user.documentMasked, /^\*\*\*\d{4}$/);
  assert.ok(profile.data.stats.ratingCount >= 1);
  assert.ok(profile.data.stats.ratingAvg >= 1 && profile.data.stats.ratingAvg <= 5);
  assert.ok(profile.data.stats.contractsDone >= 1);
  assert.ok(profile.data.stats.releasedCents > 0);
  const anon = await call("/api/profile");
  assert.equal(anon.status, 401);
});

test("notificações derivadas do estado, com marcar como lida sem aviso eterno", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const job = await call("/api/jobs", { method: "POST", token: empresa.token, body: { title: "Vaga notificação", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 25000 } });
  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} });
  assert.equal(app.status, 201);

  const before = await call("/api/notifications", { token: empresa.token });
  const notice = before.data.notifications.find((n) => n.id === `n_${app.data.application.id}`);
  assert.ok(notice, "empresa deve ser avisada da nova candidatura");
  assert.equal(notice.tab, "candidaturas");

  const read = await call("/api/notifications/read", { method: "POST", token: empresa.token, body: { ids: [notice.id] } });
  assert.equal(read.status, 200);
  const after = await call("/api/notifications", { token: empresa.token });
  assert.ok(!after.data.notifications.some((n) => n.id === notice.id), "aviso lido não reaparece");

  // Marcar todas como lidas zera a lista atual.
  const all = await call("/api/notifications", { token: empresa.token });
  await call("/api/notifications/read", { method: "POST", token: empresa.token, body: { ids: all.data.notifications.map((n) => n.id) } });
  const cleared = await call("/api/notifications", { token: empresa.token });
  assert.equal(cleared.data.notifications.length, 0);
});

test("financeiro calculado dos contratos, rotulado como simulação", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const before = await call("/api/finance", { token: freelancer.token });
  assert.equal(before.data.simulated, true);

  await completedContract(empresa, freelancer, 77700);
  const after = await call("/api/finance", { token: freelancer.token });
  assert.equal(after.data.totals.releasedCents, before.data.totals.releasedCents + 77700);
  assert.equal(after.data.totals.movedCents, after.data.totals.heldCents + after.data.totals.releasedCents);
  assert.ok(after.data.payments.some((p) => p.amountCents === 77700 && p.status === "liberado_simulado"));
});

test.after(() => server.close());
