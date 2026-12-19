import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
const { server } = await import("../src/server.js");
const { isValidCPF, isValidCNPJ } = await import("../src/validation.js");
const { db } = await import("../src/store.js");

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const ACCEPT = { serviceContractAccepted: true, serviceContractVersion: "v1" };
const call = async (path, { method = "GET", token, body } = {}) => {
  // Candidaturas dos testes de fluxo aceitam o mini contrato (como a UI faz);
  // os testes do contrato em si ficam em contract.test.js, sem este atalho.
  if (method === "POST" && /\/apply$/.test(path) && body && body.serviceContractAccepted === undefined)
    body = { ...body, ...ACCEPT };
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

// Nova semântica (2026-12-17): criar a vaga NÃO publica nem cobra — ela nasce
// "aguardando_pagamento" e só fica aberta após confirmar o pagamento simulado.
// Os testes de fluxo usam createPublishedJob (criar + pagar) para chegar ao
// mesmo ponto de antes; os testes novos cobrem a etapa de pagamento em si.
const createJob = (empresa, body) => call("/api/jobs", { method: "POST", token: empresa.token, body: { ...ACCEPT, ...body } });
const payJob = (empresa, jobId) => call(`/api/jobs/${jobId}/pay-simulated`, { method: "POST", token: empresa.token });
async function createPublishedJob(empresa, body) {
  const created = await createJob(empresa, body);
  assert.equal(created.status, 201);
  assert.equal(created.data.job.status, "aguardando_pagamento");
  const paid = await payJob(empresa, created.data.job.id);
  assert.equal(paid.status, 200);
  assert.equal(paid.data.job.status, "aberta");
  assert.equal(paid.data.job.payment.status, "retido_escrow_simulado");
  return paid;
}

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

  const job = await createPublishedJob(empresa, { title: "Teste QR", category: "Tecnologia", location: "SP", description: "Serviço de teste", budgetCents: 50000 });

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

  const job = await createPublishedJob(empresa, { title: "Vaga disputa", category: "Tecnologia", location: "SP", description: "Serviço de teste", budgetCents: 40000 });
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
  const job = await createPublishedJob(empresa, { title: "Serviço paridade", category: "Tecnologia", location: "SP", description: "Teste", budgetCents });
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
  const job = await createPublishedJob(empresa, { title: "Avaliação cedo", category: "Design", location: "Remoto", description: "Teste", budgetCents: 30000 });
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
  const job = await createPublishedJob(empresa, { title: "Vaga notificação", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 25000 });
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
  // Diária integral liberada ao freelancer; taxa de 10% (7770) capturada à parte.
  assert.equal(after.data.totals.releasedCents, before.data.totals.releasedCents + 77700);
  assert.equal(after.data.totals.feeCapturedCents, before.data.totals.feeCapturedCents + 7770);
  assert.ok(after.data.payments.some((p) => p.dailyCents === 77700 && p.feeCents === 7770
    && p.totalCents === 85470 && p.status === "liberado_simulado"));
});

// ---------- Taxa de 10%, estornos, crédito, 48h e disputa ----------
async function acceptedContract(empresa, freelancer, budgetCents = 10000, title = "Serviço taxa") {
  const job = await createPublishedJob(empresa, { title, category: "Tecnologia", location: "SP", description: "Teste", budgetCents });
  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} });
  assert.equal(app.status, 201);
  const accepted = await call(`/api/applications/${app.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);
  return { job: job.data.job, contract: accepted.data.contract };
}
async function checkedInContract(empresa, freelancer, budgetCents = 10000) {
  const { job, contract } = await acceptedContract(empresa, freelancer, budgetCents);
  const qr = await call(`/api/contracts/${contract.id}/checkin-token`, { method: "POST", token: empresa.token });
  const checkin = await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: qr.data.token } });
  assert.equal(checkin.status, 200);
  return { job, contract };
}

test("pagamento simulado: vaga nasce aguardando, invisível e sem candidatura; confirmar publica e retém diária+taxa", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const financeBefore = await call("/api/finance", { token: empresa.token });
  const job = await createJob(empresa, { title: "Diária cem", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 10000 });
  assert.equal(job.status, 201);
  assert.equal(job.data.job.dailyCents, 10000);
  assert.equal(job.data.job.feeCents, 1000);
  assert.equal(job.data.job.totalCents, 11000);
  // Ainda NÃO publicada nem retida: aguardando o pagamento simulado.
  assert.equal(job.data.job.status, "aguardando_pagamento");
  assert.equal(job.data.job.payment.status, "aguardando_pagamento_simulado");
  assert.match(job.data.job.simulatedPixCode, /^SIMULADO-/);
  assert.equal(job.data.job.chargedCents, 11000 - job.data.job.creditAppliedCents);

  // Invisível para freelancers e candidatura recusada antes do pagamento.
  const publicJobs = await call("/api/jobs");
  assert.ok(!publicJobs.data.jobs.some((j) => j.id === job.data.job.id));
  const earlyApply = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} });
  assert.equal(earlyApply.status, 409);
  // Pendente não conta como retido no financeiro.
  const financePending = await call("/api/finance", { token: empresa.token });
  assert.equal(financePending.data.totals.heldCents, financeBefore.data.totals.heldCents);
  assert.equal(financePending.data.totals.pendingPaymentCount, financeBefore.data.totals.pendingPaymentCount + 1);
  // Aviso de pagamento pendente para a empresa.
  const notif = await call("/api/notifications", { token: empresa.token });
  assert.ok(notif.data.notifications.some((n) => n.title === "Pagamento simulado pendente"));

  // Freelancer não paga vaga de empresa (403).
  assert.equal((await call(`/api/jobs/${job.data.job.id}/pay-simulated`, { method: "POST", token: freelancer.token })).status, 403);

  // Confirmar o pagamento simulado publica e retém o total.
  const paid = await payJob(empresa, job.data.job.id);
  assert.equal(paid.status, 200);
  assert.equal(paid.data.job.status, "aberta");
  assert.ok(paid.data.job.paidAt && paid.data.job.publishedAt);
  assert.equal(paid.data.job.payment.status, "retido_escrow_simulado");
  assert.equal(paid.data.job.payment.feeStatus, "retida");
  const publicAfter = await call("/api/jobs");
  assert.ok(publicAfter.data.jobs.some((j) => j.id === job.data.job.id));
  const financeAfter = await call("/api/finance", { token: empresa.token });
  assert.equal(financeAfter.data.totals.heldCents, financeBefore.data.totals.heldCents + 11000);

  // Pagar de novo: recusado.
  assert.equal((await payJob(empresa, job.data.job.id)).status, 409);
  // Arredondamento: 9999 * 10% = 999,9 -> 1000 centavos.
  const odd = await createJob(empresa, { title: "Diária ímpar", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 9999 });
  assert.equal(odd.data.job.feeCents, 1000);
  assert.equal(odd.data.job.totalCents, 10999);
});

test("vaga não preenchida: cancelar estorna 100% e encerra candidaturas", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const before = await call("/api/finance", { token: empresa.token });
  const job = await createPublishedJob(empresa, { title: "Cancelar vaga", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 10000 });
  const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} });
  assert.equal(app.status, 201);

  // Freelancer não cancela vaga; terceiro não enxerga.
  assert.equal((await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: freelancer.token })).status, 403);

  const cancelled = await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: empresa.token });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.job.status, "cancelada");
  assert.equal(cancelled.data.job.payment.status, "estornado_simulado");
  assert.equal(cancelled.data.job.payment.refundedCents, cancelled.data.job.chargedCents); // 100% do cobrado (diária + taxa − crédito)

  // Cancelar de novo e candidatar-se à vaga cancelada: recusados.
  assert.equal((await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: empresa.token })).status, 409);
  assert.equal((await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} })).status, 404);

  const apps = await call("/api/applications", { token: freelancer.token });
  const mine = apps.data.applications.find((a) => a.id === app.data.application.id);
  assert.equal(mine.status, "recusada");
  assert.equal(mine.closedReason, "vaga_cancelada");

  const notif = await call("/api/notifications", { token: freelancer.token });
  assert.ok(notif.data.notifications.some((n) => n.title === "Vaga cancelada pela empresa"));
  const after = await call("/api/finance", { token: empresa.token });
  assert.equal(after.data.totals.refundedCents, before.data.totals.refundedCents + cancelled.data.job.chargedCents);
});

test("cancelar após aceite (antes do check-in): diária estornada, taxa vira crédito aplicado na próxima vaga", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const before = await call("/api/finance", { token: empresa.token });
  const { contract } = await acceptedContract(empresa, freelancer, 10000, "Cancelar contrato");
  assert.equal(contract.payment.feeStatus, "capturada_no_aceite");

  const cancelled = await call(`/api/contracts/${contract.id}/cancel`, { method: "POST", token: freelancer.token, body: { reason: "Imprevisto" } });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.contract.status, "cancelado");
  assert.equal(cancelled.data.contract.cancelledBy, freelancer.user.id);
  assert.equal(cancelled.data.contract.payment.refundedCents, 10000);
  assert.equal(cancelled.data.contract.payment.creditGeneratedCents, 1000);
  assert.equal(cancelled.data.contract.payment.feeStatus, "convertida_em_credito");

  const mid = await call("/api/finance", { token: empresa.token });
  assert.equal(mid.data.totals.creditBalanceCents, before.data.totals.creditBalanceCents + 1000);

  // Próxima vaga reserva o crédito automaticamente: total 11000, crédito 1000+anterior.
  const job = await createJob(empresa, { title: "Usa crédito", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 10000 });
  assert.equal(job.data.job.status, "aguardando_pagamento");
  assert.equal(job.data.job.creditAppliedCents, Math.min(mid.data.totals.creditBalanceCents, 11000));
  assert.equal(job.data.job.chargedCents, 11000 - job.data.job.creditAppliedCents);
  const reserved = await call("/api/finance", { token: empresa.token });
  assert.equal(reserved.data.totals.creditBalanceCents, mid.data.totals.creditBalanceCents - job.data.job.creditAppliedCents);
  assert.equal(reserved.data.totals.creditReservedCents, job.data.job.creditAppliedCents);
  // Confirmar o pagamento consome o crédito de fato e publica a vaga.
  const paid = await payJob(empresa, job.data.job.id);
  assert.equal(paid.data.job.status, "aberta");
  const after = await call("/api/finance", { token: empresa.token });
  assert.equal(after.data.totals.creditBalanceCents, reserved.data.totals.creditBalanceCents);

  // Transição inválida: cancelar contrato já cancelado.
  assert.equal((await call(`/api/contracts/${contract.id}/cancel`, { method: "POST", token: empresa.token })).status, 409);
});

test("falta do freelancer: diária estornada, taxa em crédito e falta no histórico", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const profileBefore = await call("/api/profile", { token: freelancer.token });
  const { contract } = await acceptedContract(empresa, freelancer, 20000, "Falta teste");

  // Freelancer não registra a própria falta.
  assert.equal((await call(`/api/contracts/${contract.id}/no-show`, { method: "POST", token: freelancer.token })).status, 403);
  const noShow = await call(`/api/contracts/${contract.id}/no-show`, { method: "POST", token: empresa.token });
  assert.equal(noShow.status, 200);
  assert.equal(noShow.data.contract.status, "falta_registrada");
  assert.equal(noShow.data.contract.payment.refundedCents, 20000);
  assert.equal(noShow.data.contract.payment.creditGeneratedCents, 2000);

  const profileAfter = await call("/api/profile", { token: freelancer.token });
  assert.equal(profileAfter.data.stats.noShows, profileBefore.data.stats.noShows + 1);
  const notif = await call("/api/notifications", { token: freelancer.token });
  assert.ok(notif.data.notifications.some((n) => n.title === "Falta registrada"));
  // Falta depois do check-in não existe: transição inválida.
  assert.equal((await call(`/api/contracts/${contract.id}/no-show`, { method: "POST", token: empresa.token })).status, 409);
});

test("checkout + confirmação: diária integral liberada e taxa capturada; liberação automática em 48h", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");

  const { contract } = await checkedInContract(empresa, freelancer, 10000);
  // Empresa não faz checkout; freelancer não confirma.
  assert.equal((await call(`/api/contracts/${contract.id}/checkout`, { method: "POST", token: empresa.token })).status, 403);
  const checkout = await call(`/api/contracts/${contract.id}/checkout`, { method: "POST", token: freelancer.token });
  assert.equal(checkout.status, 200);
  assert.equal(checkout.data.contract.status, "aguardando_confirmacao");
  assert.ok(new Date(checkout.data.contract.confirmDeadlineAt) > new Date(checkout.data.contract.checkoutAt));
  assert.equal((await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: freelancer.token })).status, 403);

  const notif = await call("/api/notifications", { token: empresa.token });
  assert.ok(notif.data.notifications.some((n) => n.title === "Confirme a conclusão do serviço"));

  const done = await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: empresa.token });
  assert.equal(done.status, 200);
  assert.equal(done.data.contract.payment.releasedCents, 10000);
  assert.equal(done.data.contract.payment.feeCapturedCents, 1000);
  assert.equal(done.data.contract.payment.feeStatus, "capturada");

  // Liberação automática: checkout e relógio simulado além das 48h.
  const second = await checkedInContract(empresa, freelancer, 10000);
  await call(`/api/contracts/${second.contract.id}/checkout`, { method: "POST", token: freelancer.token });
  const stored = db.contracts.get(second.contract.id);
  stored.confirmDeadlineAt = new Date(Date.now() - 1000).toISOString(); // simula 48h passadas
  const contracts = await call("/api/contracts", { token: freelancer.token });
  const auto = contracts.data.contracts.find((c) => c.id === second.contract.id);
  assert.equal(auto.status, "concluido");
  assert.equal(auto.autoReleased, true);
  assert.equal(auto.payment.releasedCents, 10000);
  assert.equal(auto.payment.feeCapturedCents, 1000);
  const notifAuto = await call("/api/notifications", { token: freelancer.token });
  assert.ok(notifAuto.data.notifications.some((n) => n.title.includes("liberada automaticamente")));
});

test("contestação congela; retirar libera e aceitar estorno devolve diária + crédito; terceiro não acessa", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const terceiro = (await call("/api/auth/login", { method: "POST", body: { email: "outro@teste.com", password: "SenhaForte123" } })).data;

  const { contract } = await checkedInContract(empresa, freelancer, 10000);
  // Contestar antes do checkout: inválido.
  assert.equal((await call(`/api/contracts/${contract.id}/dispute`, { method: "POST", token: empresa.token, body: { reason: "Serviço incompleto" } })).status, 409);
  await call(`/api/contracts/${contract.id}/checkout`, { method: "POST", token: freelancer.token });
  // Sem motivo: inválido. Terceiro: 404 sem vazar.
  assert.equal((await call(`/api/contracts/${contract.id}/dispute`, { method: "POST", token: empresa.token, body: {} })).status, 400);
  assert.equal((await call(`/api/contracts/${contract.id}/dispute`, { method: "POST", token: terceiro.token, body: { reason: "x".repeat(10) } })).status, 404);
  assert.equal((await call(`/api/contracts/${contract.id}/cancel`, { method: "POST", token: terceiro.token })).status, 404);

  const disputed = await call(`/api/contracts/${contract.id}/dispute`, { method: "POST", token: empresa.token, body: { reason: "Serviço incompleto, faltou testar." } });
  assert.equal(disputed.status, 200);
  assert.equal(disputed.data.contract.status, "em_disputa");
  assert.equal(disputed.data.contract.payment.status, "retido_escrow_simulado"); // congelado

  // Durante a disputa, confirmar direto não libera.
  assert.equal((await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: empresa.token })).status, 409);
  // Freelancer responde; empresa retira a contestação e libera.
  const responded = await call(`/api/contracts/${contract.id}/dispute/respond`, { method: "POST", token: freelancer.token, body: { response: "Testei tudo, segue o relatório." } });
  assert.equal(responded.status, 200);
  assert.equal(responded.data.contract.dispute.response, "Testei tudo, segue o relatório.");
  const withdrawn = await call(`/api/contracts/${contract.id}/dispute/withdraw`, { method: "POST", token: empresa.token });
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.data.contract.status, "concluido");
  assert.equal(withdrawn.data.contract.payment.releasedCents, 10000);

  // Segunda disputa: freelancer aceita o estorno.
  const second = await checkedInContract(empresa, freelancer, 10000);
  await call(`/api/contracts/${second.contract.id}/checkout`, { method: "POST", token: freelancer.token });
  await call(`/api/contracts/${second.contract.id}/dispute`, { method: "POST", token: empresa.token, body: { reason: "Não foi o combinado." } });
  const refunded = await call(`/api/contracts/${second.contract.id}/dispute/accept-refund`, { method: "POST", token: freelancer.token });
  assert.equal(refunded.status, 200);
  assert.equal(refunded.data.contract.status, "cancelado");
  assert.equal(refunded.data.contract.payment.refundedCents, 10000);
  assert.equal(refunded.data.contract.payment.creditGeneratedCents, 1000);
});

test("cancelar aguardando pagamento: sem cobrança, crédito reservado restaurado e RBAC de terceiro", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const outraEmpresa = await call("/api/auth/register", { method: "POST", body: { role: "empresa", name: "Outra Empresa Ltda", email: "outra@empresa.com", password: "SenhaForte123", document: "04252011000110" } });
  assert.equal(outraEmpresa.status, 201);

  // Gera crédito (taxa de contrato cancelado) para reservar na vaga seguinte.
  const { contract } = await acceptedContract(empresa, freelancer, 10000, "Gera crédito p/ reserva");
  await call(`/api/contracts/${contract.id}/cancel`, { method: "POST", token: empresa.token });
  const before = await call("/api/finance", { token: empresa.token });
  assert.ok(before.data.totals.creditBalanceCents >= 1000);

  const job = await createJob(empresa, { title: "Cancelar sem pagar", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 10000 });
  assert.equal(job.data.job.status, "aguardando_pagamento");
  assert.ok(job.data.job.creditAppliedCents > 0);
  const reserved = await call("/api/finance", { token: empresa.token });
  assert.equal(reserved.data.totals.creditBalanceCents, before.data.totals.creditBalanceCents - job.data.job.creditAppliedCents);
  assert.equal(reserved.data.totals.heldCents, before.data.totals.heldCents);

  // Terceiro (outra empresa) não paga nem cancela: 404 sem vazar a vaga.
  assert.equal((await payJob(outraEmpresa.data, job.data.job.id)).status, 404);
  assert.equal((await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: outraEmpresa.data.token })).status, 404);

  const cancelled = await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: empresa.token });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.job.status, "cancelada");
  assert.equal(cancelled.data.job.payment.status, "cancelado_sem_cobranca");
  assert.equal(cancelled.data.job.payment.refundedCents, 0); // nada foi cobrado, nada a estornar

  const after = await call("/api/finance", { token: empresa.token });
  assert.equal(after.data.totals.creditBalanceCents, before.data.totals.creditBalanceCents); // crédito restaurado
  assert.equal(after.data.totals.refundedCents, before.data.totals.refundedCents);
  assert.equal(after.data.totals.heldCents, before.data.totals.heldCents);
  assert.equal(after.data.totals.pendingPaymentCount, before.data.totals.pendingPaymentCount);

  // Pagar vaga cancelada e cancelar de novo: recusados.
  assert.equal((await payJob(empresa, job.data.job.id)).status, 409);
  assert.equal((await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: empresa.token })).status, 409);

  const notif = await call("/api/notifications", { token: empresa.token });
  assert.ok(notif.data.notifications.some((n) => n.title === "Vaga cancelada sem cobrança (simulado)"));
});

test("crédito cobre 100% do total: pagamento simulado de R$ 0,00 publica a vaga", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  // Crédito grande: taxa de R$ 200 de um contrato cancelado antes do check-in.
  const { contract } = await acceptedContract(empresa, freelancer, 200000, "Gera crédito grande");
  await call(`/api/contracts/${contract.id}/cancel`, { method: "POST", token: empresa.token });
  const before = await call("/api/finance", { token: empresa.token });
  assert.ok(before.data.totals.creditBalanceCents >= 11000);

  const job = await createJob(empresa, { title: "Crédito cobre tudo", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 10000 });
  assert.equal(job.data.job.creditAppliedCents, 11000);
  assert.equal(job.data.job.chargedCents, 0);

  const paid = await payJob(empresa, job.data.job.id);
  assert.equal(paid.status, 200);
  assert.equal(paid.data.job.status, "aberta");
  assert.equal(paid.data.job.payment.status, "retido_escrow_simulado");
  assert.equal(paid.data.job.payment.chargedCents, 0);
  const after = await call("/api/finance", { token: empresa.token });
  assert.equal(after.data.totals.creditBalanceCents, before.data.totals.creditBalanceCents - 11000);
  assert.equal(after.data.totals.heldCents, before.data.totals.heldCents + 11000);
});

test("carteira do freelancer: diária liberada vira saldo e saque simulado reduz", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const before = await call("/api/wallet", { token: freelancer.token });
  assert.equal(before.status, 200);
  assert.equal(before.data.simulated, true);

  const { contract } = await acceptedContract(empresa, freelancer, 10000, "Carteira freelancer");
  const qr = await call(`/api/contracts/${contract.id}/checkin-token`, { method: "POST", token: empresa.token });
  await call("/api/checkin", { method: "POST", token: freelancer.token, body: { token: qr.data.token } });
  await call(`/api/contracts/${contract.id}/complete`, { method: "POST", token: empresa.token });

  const after = await call("/api/wallet", { token: freelancer.token });
  // Diária integral (R$ 100) disponível; taxa de 10% não sai do freelancer.
  assert.equal(after.data.balances.availableCents, before.data.balances.availableCents + 10000);
  assert.ok(after.data.transactions.some((t) => t.type === "diaria_liberada" && t.amountCents === 10000));

  // Saques inválidos: valor zero, chave inválida e acima do saldo.
  assert.equal((await call("/api/wallet/withdraw", { method: "POST", token: freelancer.token,
    body: { amountCents: 0, pixKey: "freelancer@demo.com" } })).status, 400);
  assert.equal((await call("/api/wallet/withdraw", { method: "POST", token: freelancer.token,
    body: { amountCents: 100, pixKey: "nao-e-chave" } })).status, 400);
  assert.equal((await call("/api/wallet/withdraw", { method: "POST", token: freelancer.token,
    body: { amountCents: after.data.balances.availableCents + 1, pixKey: "freelancer@demo.com" } })).status, 409);

  const withdrawn = await call("/api/wallet/withdraw", { method: "POST", token: freelancer.token,
    body: { amountCents: 4000, pixKey: "freelancer@demo.com" } });
  assert.equal(withdrawn.status, 201);
  assert.equal(withdrawn.data.withdrawal.status, "concluido_simulado");
  assert.equal(withdrawn.data.withdrawal.pixKeyType, "email");
  assert.ok(!JSON.stringify(withdrawn.data.withdrawal).includes("freelancer@demo.com")); // chave mascarada
  assert.equal(withdrawn.data.wallet.balances.availableCents, after.data.balances.availableCents - 4000);
  assert.ok(withdrawn.data.wallet.transactions.some((t) => t.type === "saque" && t.amountCents === -4000));
});

test("carteira da empresa: estorno vira disponível, crédito não é sacável, RBAC", async () => {
  const empresa = await login("empresa@demo.com");
  const before = await call("/api/wallet", { token: empresa.token });

  const job = await createPublishedJob(empresa, { title: "Carteira empresa", category: "Teste", location: "SP", description: "Teste", budgetCents: 10000 });
  const held = await call("/api/wallet", { token: empresa.token });
  assert.ok(held.data.balances.heldCents >= before.data.balances.heldCents + 11000 - (job.data.job.creditAppliedCents || 0));

  await call(`/api/jobs/${job.data.job.id}/cancel`, { method: "POST", token: empresa.token });
  const after = await call("/api/wallet", { token: empresa.token });
  // Estorno do valor cobrado entra no disponível; crédito restaurado fica separado.
  assert.equal(after.data.balances.availableCents,
    before.data.balances.availableCents + job.data.job.chargedCents);
  assert.ok(after.data.transactions.some((t) => t.type === "estorno"));

  // Terceiro sem saldo não saca do saldo alheio e não vê o extrato dos outros.
  const terceiro = await call("/api/auth/register", { method: "POST",
    body: { role: "freelancer", name: "Terceiro Carteira", email: "terceiro.carteira@teste.com", password: "SenhaForte123", document: "39053344705" } });
  assert.equal(terceiro.status, 201);
  const walletTerceiro = await call("/api/wallet", { token: terceiro.data.token });
  assert.equal(walletTerceiro.data.balances.availableCents, 0);
  assert.equal(walletTerceiro.data.transactions.length, 0);
  assert.equal((await call("/api/wallet/withdraw", { method: "POST", token: terceiro.data.token,
    body: { amountCents: 100, pixKey: "terceiro@teste.com" } })).status, 409);
  assert.equal((await call("/api/wallet")).status, 401);
});


test("busca e filtros de vagas: acento, categoria, local, faixa, ordenação e invisível", async () => {
  const empresa = await login("empresa@demo.com");
  const mk = (body) => createPublishedJob(empresa, body);
  const a = await mk({ title: "Zeladoria noturna predial", category: "ZeladoriaTeste", location: "São José/SP — presencial", description: "Ronda e portaria.", budgetCents: 40000 });
  const b = await mk({ title: "Zeladoria diurna comercial", category: "ZeladoriaTeste", location: "Curitiba/PR — presencial", description: "Portaria comercial.", budgetCents: 90000 });
  const c = await mk({ title: "Jardinagem de condomínio", category: "JardinagemTeste", location: "São José/SP — presencial", description: "Poda e manutenção de jardim.", budgetCents: 65000 });
  // Datas controladas para a ordenação "mais recentes" ser determinística.
  const setWhen = (id, iso) => { const j = db.jobs.get(id); j.createdAt = iso; j.publishedAt = iso; };
  setWhen(a.data.job.id, "2026-12-10T10:00:00.000Z");
  setWhen(b.data.job.id, "2026-12-12T10:00:00.000Z");
  setWhen(c.data.job.id, "2026-12-11T10:00:00.000Z");
  // Vaga aguardando pagamento com o mesmo termo: nunca aparece no público.
  const pending = await createJob(empresa, { title: "Zeladoria aguardando pagamento", category: "ZeladoriaTeste", location: "São José/SP — presencial", description: "Não publicada.", budgetCents: 50000 });
  assert.equal(pending.status, 201);

  const titles = (r) => r.data.jobs.map((j) => j.title);
  // Busca sem acento/caixa encontra "São José" e "condomínio"; termos combinam (E).
  let r = await call("/api/jobs?q=sao%20jose%20zeladoria");
  assert.deepEqual(titles(r), ["Zeladoria noturna predial"]);
  r = await call("/api/jobs?q=CONDOMINIO");
  assert.deepEqual(titles(r), ["Jardinagem de condomínio"]);
  // Categoria (normalizada) + facetas derivadas das vagas abertas.
  r = await call("/api/jobs?category=zeladoriateste");
  assert.equal(r.data.total, 2);
  assert.ok(r.data.filters.categories.includes("ZeladoriaTeste"));
  assert.ok(r.data.filters.locations.some((l) => l.includes("São José")));
  // Local por trecho normalizado.
  r = await call("/api/jobs?location=curitiba&category=ZeladoriaTeste");
  assert.deepEqual(titles(r), ["Zeladoria diurna comercial"]);
  // Faixa de diária em centavos (inclusiva).
  r = await call("/api/jobs?category=ZeladoriaTeste&minDailyCents=40000&maxDailyCents=40000");
  assert.deepEqual(titles(r), ["Zeladoria noturna predial"]);
  r = await call("/api/jobs?minDailyCents=60000&maxDailyCents=90000&q=zeladoria");
  assert.deepEqual(titles(r), ["Zeladoria diurna comercial"]);
  // Ordenações dentro da categoria de teste.
  r = await call("/api/jobs?category=ZeladoriaTeste&sort=daily_desc");
  assert.deepEqual(titles(r), ["Zeladoria diurna comercial", "Zeladoria noturna predial"]);
  r = await call("/api/jobs?category=ZeladoriaTeste&sort=daily_asc");
  assert.deepEqual(titles(r), ["Zeladoria noturna predial", "Zeladoria diurna comercial"]);
  r = await call("/api/jobs?category=ZeladoriaTeste&sort=recent");
  assert.deepEqual(titles(r), ["Zeladoria diurna comercial", "Zeladoria noturna predial"]);
  // Combinação sem resultado e parâmetros inválidos = 400 claro.
  r = await call("/api/jobs?q=zeladoria&location=curitiba&maxDailyCents=10000");
  assert.equal(r.data.total, 0);
  assert.equal((await call("/api/jobs?sort=barata")).status, 400);
  assert.equal((await call("/api/jobs?minDailyCents=-5")).status, 400);
  assert.equal((await call("/api/jobs?minDailyCents=90000&maxDailyCents=10000")).status, 400);
  // A aguardando pagamento segue invisível mesmo casando com a busca.
  r = await call("/api/jobs?q=aguardando%20pagamento");
  assert.equal(r.data.total, 0);
});

test("recusa manual com motivo: freelancer avisado, sem recandidatura, vaga e escrow intactos", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const outro = (await call("/api/auth/login", { method: "POST", body: { email: "outro@teste.com", password: "SenhaForte123" } })).data;
  assert.ok(outro.token);
  // Conta criada em teste anterior (documento único): reutiliza via login.
  const outraEmpresa = { data: (await call("/api/auth/login", { method: "POST", body: { email: "outra@empresa.com", password: "SenhaForte123" } })).data };
  assert.ok(outraEmpresa.data.token);

  const job = await createPublishedJob(empresa, { title: "Vaga recusa manual", category: "Tecnologia", location: "SP", description: "Teste", budgetCents: 50000 });
  const app1 = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: { message: "Eu faço" } });
  const app2 = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: outro.token, body: { message: "Eu também" } });
  assert.equal(app1.status, 201);
  assert.equal(app2.status, 201);

  // RBAC: freelancer não recusa (403); outra empresa não enxerga (404).
  const byFreelancer = await call(`/api/applications/${app1.data.application.id}/reject`, { method: "POST", token: freelancer.token, body: { reason: "Outro motivo" } });
  assert.equal(byFreelancer.status, 403);
  const byOtherCompany = await call(`/api/applications/${app1.data.application.id}/reject`, { method: "POST", token: outraEmpresa.data.token, body: { reason: "Outro motivo" } });
  assert.equal(byOtherCompany.status, 404);

  // Mensagem acima do limite é recusada sem alterar a candidatura.
  const tooLong = await call(`/api/applications/${app1.data.application.id}/reject`, { method: "POST", token: empresa.token, body: { reason: "Outro motivo", message: "x".repeat(281) } });
  assert.equal(tooLong.status, 400);

  const rejected = await call(`/api/applications/${app1.data.application.id}/reject`, {
    method: "POST", token: empresa.token,
    body: { reason: "Experiência insuficiente", message: "Obrigado pelo interesse; precisamos de mais experiência nesta área." },
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.data.application.status, "recusada");
  assert.equal(rejected.data.application.closedReason, "recusada_empresa");
  assert.equal(rejected.data.application.rejectReason, "Experiência insuficiente");
  assert.match(rejected.data.application.rejectMessage, /mais experiência/);
  assert.ok(rejected.data.application.rejectedAt);

  // Freelancer vê motivo/mensagem no histórico e recebe notificação com o motivo.
  const mine = await call("/api/applications", { token: freelancer.token });
  const seen = mine.data.applications.find((a) => a.id === app1.data.application.id);
  assert.equal(seen.rejectReason, "Experiência insuficiente");
  assert.match(seen.rejectMessage, /mais experiência/);
  const notif = await call("/api/notifications", { token: freelancer.token });
  const notice = notif.data.notifications.find((n) => n.id === `n_${app1.data.application.id}`);
  assert.equal(notice.title, "Candidatura recusada");
  assert.match(notice.detail, /Experiência insuficiente/);

  // Recandidatura à mesma vaga: recusada com mensagem clara.
  const reapply = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: freelancer.token, body: {} });
  assert.equal(reapply.status, 409);
  assert.match(reapply.data.error, /foi recusada pela empresa/);

  // Recusar de novo: 409. Vaga segue aberta e escrow intacto (retido).
  const again = await call(`/api/applications/${app1.data.application.id}/reject`, { method: "POST", token: empresa.token, body: {} });
  assert.equal(again.status, 409);
  const myJobs = await call("/api/jobs?mine=1", { token: empresa.token });
  const stillOpen = myJobs.data.jobs.find((j) => j.id === job.data.job.id);
  assert.equal(stillOpen.status, "aberta");
  assert.equal(stillOpen.payment.status, "retido_escrow_simulado");
  assert.equal(stillOpen.payment.chargedCents, 55000);

  // Aceitar outra candidatura depois da recusa continua funcionando;
  // recusar a já aceita é 409.
  const accepted = await call(`/api/applications/${app2.data.application.id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);
  const rejectAccepted = await call(`/api/applications/${app2.data.application.id}/reject`, { method: "POST", token: empresa.token, body: {} });
  assert.equal(rejectAccepted.status, 409);
});

test("recusa sem motivo usa padrão educado; recusa automática diz vaga preenchida", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const outro = (await call("/api/auth/login", { method: "POST", body: { email: "outro@teste.com", password: "SenhaForte123" } })).data;
  const terceiro = { data: (await call("/api/auth/login", { method: "POST", body: { email: "terceiro.carteira@teste.com", password: "SenhaForte123" } })).data };
  assert.ok(terceiro.data.token);

  const job = await createPublishedJob(empresa, { title: "Vaga motivos", category: "Design", location: "Remoto", description: "Teste", budgetCents: 30000 });
  const apps = [];
  for (const who of [freelancer, outro, terceiro.data]) {
    const app = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: who.token, body: {} });
    assert.equal(app.status, 201);
    apps.push(app.data.application);
  }
  const rejected = await call(`/api/applications/${apps[0].id}/reject`, { method: "POST", token: empresa.token, body: {} });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.data.application.rejectReason, "A empresa optou por outro perfil desta vez.");
  assert.equal(rejected.data.application.rejectMessage, null);

  const accepted = await call(`/api/applications/${apps[1].id}/accept`, { method: "POST", token: empresa.token });
  assert.equal(accepted.status, 201);
  const list = await call("/api/applications", { token: empresa.token });
  const auto = list.data.applications.find((a) => a.id === apps[2].id);
  assert.equal(auto.status, "recusada");
  assert.equal(auto.closedReason, "vaga_preenchida");
  assert.equal(auto.rejectReason, "Vaga preenchida por outro profissional");
});


// Foto de perfil + reputação/verificado nos cards (pacote rápido de design).
// JPEG mínimo válido (assinatura FF D8 FF) e PNG mínimo (assinatura PNG).
const tinyJpeg = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]).toString("base64");
const tinyPng = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");

test("foto de perfil: dono envia/troca/remove; tipo, assinatura e tamanho inválidos são recusados", async () => {
  const freelancer = await login("freelancer@demo.com");
  const empresa = await login("empresa@demo.com");

  // Sem login não altera foto de ninguém.
  const anon = await call("/api/profile/photo", { method: "POST", body: { photoDataUrl: tinyJpeg } });
  assert.equal(anon.status, 401);

  const set = await call("/api/profile/photo", { method: "POST", token: freelancer.token, body: { photoDataUrl: tinyJpeg } });
  assert.equal(set.status, 200);
  assert.equal(set.data.user.photoDataUrl, tinyJpeg);
  assert.equal(set.data.user.document, undefined);

  // A foto do freelancer NÃO muda a foto da empresa (só o dono, via sessão).
  const empProfile = await call("/api/profile", { token: empresa.token });
  assert.equal(empProfile.data.user.photoDataUrl, null);

  // Mime não permitido, assinatura forjada e base64 quebrado: 400.
  for (const bad of [
    "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
    "data:image/png;base64," + Buffer.from("isto nao e png").toString("base64"),
    "data:image/jpeg;base64,!!!",
    "https://exemplo.com/foto.jpg",
    12345,
  ]) {
    const res = await call("/api/profile/photo", { method: "POST", token: freelancer.token, body: { photoDataUrl: bad } });
    assert.equal(res.status, 400, `deveria recusar: ${String(bad).slice(0, 40)}`);
  }
  // Acima do limite decodificado (200 KB): 400 mesmo com assinatura válida.
  const big = "data:image/jpeg;base64," + Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(210 * 1024, 1),
  ]).toString("base64");
  const tooBig = await call("/api/profile/photo", { method: "POST", token: freelancer.token, body: { photoDataUrl: big } });
  assert.equal(tooBig.status, 400);

  // Trocar por PNG válido e depois remover volta às iniciais (null).
  const swapped = await call("/api/profile/photo", { method: "POST", token: freelancer.token, body: { photoDataUrl: tinyPng } });
  assert.equal(swapped.status, 200);
  assert.equal(swapped.data.user.photoDataUrl, tinyPng);
  const removed = await call("/api/profile/photo", { method: "POST", token: freelancer.token, body: { photoDataUrl: null } });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.user.photoDataUrl, null);
});

test("reputação e verificado nos cards: dado real, sem vazar documento/e-mail", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");

  // Vagas abertas trazem empresa verificada (seed), reputação e foto (null).
  const jobs = await call("/api/jobs", { token: freelancer.token });
  assert.equal(jobs.status, 200);
  assert.ok(jobs.data.jobs.length > 0);
  for (const j of jobs.data.jobs) {
    assert.equal(j.companyVerified, true);
    assert.equal(typeof j.companyRatingCount, "number");
    assert.ok("companyRatingAvg" in j && "companyPhotoUrl" in j);
    assert.equal(j.document, undefined);
    assert.equal(j.companyDocument, undefined);
    assert.equal(j.companyEmail, undefined);
  }

  // Cadastro novo NÃO nasce verificado (sem KYC, sem selo inventado).
  const novo = await call("/api/auth/register", { method: "POST", body: {
    role: "freelancer", name: "Novo Freelancer", email: "novo.foto@teste.com",
    password: "SenhaForte123", document: "12345678909",
  } });
  assert.equal(novo.status, 201);
  assert.equal(novo.data.user.verified, false);
  assert.equal(novo.data.user.photoDataUrl, null);

  // Candidatura do novo freelancer: empresa vê verified=false e sem avaliações.
  const job = await createPublishedJob(empresa, { title: "Vaga reputação", category: "Teste", location: "SP", description: "Teste de reputação", budgetCents: 30000 });
  const applied = await call(`/api/jobs/${job.data.job.id}/apply`, { method: "POST", token: novo.data.token, body: { message: "Oi" } });
  assert.equal(applied.status, 201);
  const apps = await call("/api/applications", { token: empresa.token });
  const mine = apps.data.applications.find((a) => a.id === applied.data.application.id);
  assert.ok(mine);
  assert.equal(mine.freelancerVerified, false);
  assert.equal(mine.freelancerRatingCount, 0);
  assert.equal(mine.freelancerRatingAvg, null);
  assert.equal(mine.freelancerPhotoUrl, null);
  assert.equal(mine.companyVerified, true);
  assert.equal(JSON.stringify(mine).includes("12345678909"), false);
});

test.after(() => server.close());
