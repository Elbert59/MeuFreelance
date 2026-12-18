import http from "node:http";
import QRCode from "qrcode";
import { db, audit, publicUser } from "./store.js";
import { issueToken, verifyToken, hashPassword, verifyPassword, newId, newNonce } from "./security.js";
import { validateDocumentForRole, isEmail, strongPassword, pixKeyType, maskPixKey, validatePhotoDataUrl } from "./validation.js";

const PORT = Number(process.env.PORT || 3333);
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173").split(",");

// Rate-limit simples por IP (produção: Redis + WAF). Protege login/cadastro/check-in.
const hits = new Map();
function rateLimited(ip, bucket, limit = 30, windowMs = 60_000) {
  const key = `${bucket}:${ip}`, now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  return arr.length > limit;
}

function send(res, status, body, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}
const fail = (res, status, error, origin) => send(res, status, { error }, origin);

async function readJson(req, maxChars = 100_000) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > maxChars) throw new Error("payload_too_large");
  }
  return raw ? JSON.parse(raw) : {};
}

function authUser(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const payload = verifyToken(token);
  if (!payload?.sub) return null;
  return db.users.get(payload.sub) || null;
}
const requireRole = (user, role) => user && user.role === role;

// Reputação pública compacta: média/contagem reais das avaliações recebidas.
// "Verificado" só quando o estado diz (seed demo); cadastro novo = false até KYC.
function ratingSummary(userId) {
  const received = db.reviews.filter((r) => r.toId === userId);
  return {
    ratingCount: received.length,
    ratingAvg: received.length
      ? Math.round((received.reduce((sum, r) => sum + r.rating, 0) / received.length) * 10) / 10
      : null,
  };
}
const partyView = (prefix, userId) => {
  const u = db.users.get(userId);
  const rating = ratingSummary(userId);
  return {
    [`${prefix}Name`]: u?.name || null,
    [`${prefix}Verified`]: u?.verified === true,
    [`${prefix}PhotoUrl`]: u?.photoDataUrl || null,
    [`${prefix}RatingAvg`]: rating.ratingAvg,
    [`${prefix}RatingCount`]: rating.ratingCount,
  };
};
const jobView = (job) => ({ ...job, companyName: db.users.get(job.companyId)?.name || "Empresa",
  ...partyView("company", job.companyId) });

// Busca/filtros de vagas: normalização sem acentos/caixa para "sao paulo"
// encontrar "São Paulo". Parâmetros inválidos = 400 claro (nunca ignorar em
// silêncio, para o cliente não achar que filtrou quando não filtrou).
const normalizeText = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().trim().replace(/\s+/g, " ");
const JOB_SORTS = ["recent", "daily_desc", "daily_asc"];
function parseJobFilters(params) {
  const sort = params.get("sort") || "recent";
  if (!JOB_SORTS.includes(sort)) return { error: "Ordenação inválida. Use recent, daily_desc ou daily_asc." };
  const cents = (name) => {
    const raw = params.get(name);
    if (raw === null || raw === "") return null;
    if (!/^\d+$/.test(raw)) return undefined;
    return Number(raw);
  };
  const minDailyCents = cents("minDailyCents"), maxDailyCents = cents("maxDailyCents");
  if (minDailyCents === undefined || maxDailyCents === undefined)
    return { error: "Faixa de diária inválida: use centavos inteiros, sem sinal." };
  if (minDailyCents !== null && maxDailyCents !== null && minDailyCents > maxDailyCents)
    return { error: "Diária mínima maior que a máxima." };
  return { q: normalizeText(params.get("q")), category: normalizeText(params.get("category")),
    location: normalizeText(params.get("location")), minDailyCents, maxDailyCents, sort };
}
function filterJobs(jobs, f) {
  const daily = (j) => j.dailyCents ?? j.budgetCents;
  const when = (j) => Date.parse(j.publishedAt || j.createdAt || 0) || 0;
  const terms = f.q ? f.q.split(" ") : [];
  const found = jobs.filter((j) => {
    const haystack = normalizeText(`${j.title} ${j.description} ${j.category} ${j.location} ${db.users.get(j.companyId)?.name || ""}`);
    return terms.every((t) => haystack.includes(t))
      && (!f.category || normalizeText(j.category) === f.category)
      && (!f.location || normalizeText(j.location).includes(f.location))
      && (f.minDailyCents === null || daily(j) >= f.minDailyCents)
      && (f.maxDailyCents === null || daily(j) <= f.maxDailyCents);
  });
  if (f.sort === "daily_desc") found.sort((a, b) => daily(b) - daily(a) || when(b) - when(a));
  else if (f.sort === "daily_asc") found.sort((a, b) => daily(a) - daily(b) || when(b) - when(a));
  else found.sort((a, b) => when(b) - when(a));
  return found;
}
const jobFacets = (jobs) => ({
  categories: [...new Set(jobs.map((j) => j.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
  locations: [...new Set(jobs.map((j) => j.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
});
const contractView = (c) => ({
  ...c,
  jobTitle: db.jobs.get(c.jobId)?.title,
  ...partyView("company", c.companyId),
  ...partyView("freelancer", c.freelancerId),
  payment: [...db.payments.values()].find((p) => p.contractId === c.id) || null,
});
const paymentView = (p) => ({
  ...p,
  jobTitle: db.jobs.get(p.jobId || db.contracts.get(p.contractId)?.jobId)?.title,
  freelancerName: db.users.get(p.freelancerId)?.name,
  companyName: db.users.get(p.companyId)?.name,
});
const reviewView = (r) => ({
  ...r,
  fromName: db.users.get(r.fromId)?.name,
  fromPhotoUrl: db.users.get(r.fromId)?.photoDataUrl || null,
  toName: db.users.get(r.toId)?.name,
  jobTitle: db.jobs.get(db.contracts.get(r.contractId)?.jobId)?.title,
});

// ---------- Taxa de 10%, crédito, estorno e liberação automática ----------
// Modelo: taxa = 10% da diária, paga SÓ pela empresa (diária integral do
// freelancer). A vaga nasce "aguardando_pagamento": a empresa confirma o
// PAGAMENTO SIMULADO (Pix fictício, nenhum dinheiro real) e só então a vaga é
// publicada e o total (diária+taxa) entra retido em escrow SIMULADO; a taxa só
// é capturada no aceite/conclusão. Crédito da empresa (de cancelamentos) é
// RESERVADO na criação, consumido de fato na confirmação do pagamento e
// restaurado se a vaga for cancelada antes de pagar (sem cobrança).
export const FEE_RATE = 0.10;
export const CONFIRM_WINDOW_MS = 48 * 60 * 60 * 1000;
const feeFor = (dailyCents) => Math.round(dailyCents * FEE_RATE);
const paymentOfJob = (jobId) => [...db.payments.values()].find((x) => x.jobId === jobId) || null;
const paymentOfContract = (contractId) => [...db.payments.values()].find((x) => x.contractId === contractId) || null;
const creditBalance = (companyId) => db.credits
  .filter((c) => c.companyId === companyId).reduce((sum, c) => sum + c.remainingCents, 0);
function grantCredit(companyId, amountCents, source) {
  if (amountCents <= 0) return null;
  const credit = { id: newId("crd"), companyId, amountCents, remainingCents: amountCents,
    source, createdAt: new Date().toISOString() };
  db.credits.push(credit);
  return credit;
}
function consumeCredit(companyId, amountCents) {
  let remaining = amountCents;
  for (const c of db.credits.filter((x) => x.companyId === companyId && x.remainingCents > 0)) {
    if (remaining <= 0) break;
    const use = Math.min(c.remainingCents, remaining);
    c.remainingCents -= use; remaining -= use;
  }
  return amountCents - remaining;
}
// Estorno total (vaga aberta cancelada): devolve o cobrado e restaura o crédito usado.
function refundFull(payment, actorId, action) {
  const now = new Date().toISOString();
  payment.status = "estornado_simulado";
  payment.feeStatus = "estornada";
  payment.refundedCents = payment.chargedCents;
  payment.creditGeneratedCents = payment.creditAppliedCents;
  payment.refundedAt = now;
  if (payment.creditAppliedCents > 0) {
    grantCredit(payment.companyId, payment.creditAppliedCents, "credito_restaurado_cancelamento_vaga");
    payment.creditGeneratedAt = now;
  }
  audit(actorId, action, payment.id);
}
// Cancelamento/falta/disputa aceita: diária estornada 100% e taxa vira crédito.
// O crédito aplicado na criação abate primeiro a taxa, depois a diária; por isso
// o crédito gerado = taxa + parte da diária paga com crédito (sem contar 2x).
function refundDailyFeeToCredit(payment, actorId, action) {
  const now = new Date().toISOString();
  const creditOnDaily = Math.max(0, payment.creditAppliedCents - payment.feeCents);
  payment.status = "estornado_simulado";
  payment.feeStatus = "convertida_em_credito";
  payment.refundedCents = payment.dailyCents - creditOnDaily;
  payment.creditGeneratedCents = payment.feeCents + creditOnDaily;
  payment.refundedAt = now;
  payment.creditGeneratedAt = now;
  grantCredit(payment.companyId, payment.creditGeneratedCents, action);
  audit(actorId, action, payment.id);
}
function releasePayment(contract, payment, actorId, auto = false) {
  const now = new Date().toISOString();
  contract.status = "concluido";
  contract.completedAt = now;
  contract.autoReleased = auto;
  if (payment) {
    payment.status = "liberado_simulado";
    payment.feeStatus = "capturada";
    payment.releasedCents = payment.dailyCents; // diária integral ao freelancer (Pix simulado)
    payment.feeCapturedCents = payment.feeCents; // taxa de 10% da plataforma
    payment.releasedAt = now;
    payment.autoReleased = auto;
  }
  audit(actorId, auto ? "contract.auto_released_48h" : "contract.complete_payment_released", contract.id);
}
// Liberação automática: checkout sem confirmação/contestação em 48h libera a
// diária. Avaliação preguiçosa a cada requisição autenticada (protótipo);
// produção: fila/job agendado + webhooks do PSP.
function processAutoRelease(now = Date.now()) {
  for (const c of db.contracts.values()) {
    if (c.status === "aguardando_confirmacao" && c.confirmDeadlineAt
        && new Date(c.confirmDeadlineAt).getTime() <= now) {
      releasePayment(c, paymentOfContract(c.id), "sistema", true);
    }
  }
}
const ACTIVE_CONTRACT = ["aguardando_checkin", "em_execucao", "aguardando_confirmacao", "em_disputa"];

// Recusa de candidatura: manual (empresa escolhe motivo rápido + mensagem
// curta opcional) ou automática (vaga preenchida/cancelada). Motivo vazio usa
// texto padrão educado; texto livre é limitado. Recusar NÃO preenche a vaga,
// NÃO mexe em escrow/taxa/crédito e o freelancer não se candidata de novo.
export const REJECT_REASONS = [
  "Perfil não combina com a vaga",
  "Experiência insuficiente",
  "Disponibilidade não atende",
  "Já escolhemos outro profissional",
  "Outro motivo",
];
const DEFAULT_REJECT_REASON = "A empresa optou por outro perfil desta vez.";
function rejectApplication(app, closedReason, reason, message = null) {
  app.status = "recusada";
  app.closedReason = closedReason;
  app.rejectReason = reason;
  app.rejectMessage = message || null;
  app.rejectedAt = new Date().toISOString();
}

// Resumo do perfil: mesmos campos da demo (paridade), calculados do estado real.
function profileStats(user) {
  const mine = (c) => c.companyId === user.id || c.freelancerId === user.id;
  const received = db.reviews.filter((r) => r.toId === user.id);
  return {
    jobs: user.role === "empresa"
      ? [...db.jobs.values()].filter((j) => j.companyId === user.id).length
      : [...db.jobs.values()].filter((j) => j.status === "aberta").length,
    applications: [...db.applications.values()]
      .filter((a) => user.role === "empresa" ? a.companyId === user.id : a.freelancerId === user.id).length,
    contractsActive: [...db.contracts.values()].filter((c) => mine(c) && ACTIVE_CONTRACT.includes(c.status)).length,
    contractsDone: [...db.contracts.values()].filter((c) => mine(c) && c.status === "concluido").length,
    noShows: [...db.contracts.values()].filter((c) => c.freelancerId === user.id && c.status === "falta_registrada").length,
    heldCents: [...db.payments.values()].filter((p) => mine(p) && p.status.startsWith("retido"))
      .reduce((s, p) => s + (p.totalCents ?? p.amountCents), 0),
    releasedCents: [...db.payments.values()].filter((p) => mine(p) && p.status.startsWith("liberado"))
      .reduce((s, p) => s + (p.releasedCents ?? p.amountCents), 0),
    creditBalanceCents: user.role === "empresa" ? creditBalance(user.id) : 0,
    ratingCount: received.length,
    ratingAvg: received.length
      ? Math.round((received.reduce((s, r) => s + r.rating, 0) / received.length) * 10) / 10
      : null,
  };
}


// ---------- Carteira virtual (saldos, extrato e saque SIMULADO) ----------
// Regra de saldos (documentada no README):
// - Freelancer: disponível = diárias liberadas − saques simulados.
// - Empresa: disponível = estornos recebidos (diária/total devolvido) − saques.
//   O crédito de taxa NÃO é sacável: abate a próxima vaga (política vigente).
// - Retido = escrow simulado em andamento; disputa e aguardando pagamento
//   aparecem separados e não entram no disponível.
// Produção: saldo real só existe em conta de pagamento de PSP licenciado;
// a plataforma nunca custodia dinheiro sem autorização do Banco Central.
function walletView(user) {
  const payments = [...db.payments.values()]
    .filter((p) => p.companyId === user.id || p.freelancerId === user.id);
  const withdrawals = db.withdrawals.filter((w) => w.userId === user.id);
  const sum = (list, f) => list.reduce((x, p) => x + (f(p) || 0), 0);
  const held = payments.filter((p) => p.status.startsWith("retido"));
  const disputeIds = new Set([...db.contracts.values()].filter((c) => c.status === "em_disputa").map((c) => c.id));
  const disputed = payments.filter((p) => disputeIds.has(p.contractId));
  const pendingPay = payments.filter((p) => p.status === "aguardando_pagamento_simulado");
  const withdrawnCents = sum(withdrawals, (w) => w.amountCents);
  const earnedCents = user.role === "freelancer"
    ? sum(payments.filter((p) => p.status.startsWith("liberado")), (p) => p.releasedCents ?? p.dailyCents)
    : sum(payments.filter((p) => p.status === "estornado_simulado"), (p) => p.refundedCents);
  const jobTitle = (p) => db.jobs.get(p.jobId || db.contracts.get(p.contractId)?.jobId)?.title || "Serviço";
  const tx = [];
  const add = (at, type, label, amountCents, p) => { if (at && amountCents) tx.push({
    id: `${type}_${p?.id || at}`, at, type, label, amountCents, jobTitle: p ? jobTitle(p) : null }); };
  for (const p of payments) {
    if (user.role === "empresa") {
      add(p.paidAt, "pagamento_vaga", "Pagamento da vaga (simulado)", -p.chargedCents, p);
      if (p.creditAppliedCents) add(p.paidAt, "credito_usado", "Crédito usado na vaga", p.creditAppliedCents, p);
      add(p.refundedAt, "estorno", "Estorno recebido (simulado)", p.refundedCents, p);
      add(p.creditGeneratedAt, "credito_gerado", "Crédito gerado (abate próxima vaga)", p.creditGeneratedCents, p);
      add(p.releasedAt, "taxa_capturada", "Taxa de 10% capturada", -p.feeCapturedCents, p);
    } else {
      add(p.releasedAt, "diaria_liberada", p.autoReleased ? "Diária liberada automática (48h)" : "Diária liberada", p.releasedCents, p);
    }
  }
  for (const w of withdrawals) tx.push({ id: w.id, at: w.createdAt, type: "saque",
    label: `Saque simulado · Pix ${w.pixKeyType} ${w.pixKeyMasked}`, amountCents: -w.amountCents, jobTitle: null });
  tx.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return {
    simulated: true,
    balances: {
      availableCents: Math.max(0, earnedCents - withdrawnCents),
      heldCents: user.role === "empresa"
        ? sum(held, (p) => p.totalCents ?? p.amountCents)
        : sum(held, (p) => p.dailyCents ?? p.amountCents),
      heldCount: held.length,
      pendingPaymentCents: user.role === "empresa" ? sum(pendingPay, (p) => p.chargedCents) : 0,
      pendingPaymentCount: user.role === "empresa" ? pendingPay.length : 0,
      creditBalanceCents: user.role === "empresa" ? creditBalance(user.id) : 0,
      creditReservedCents: user.role === "empresa" ? sum(pendingPay, (p) => p.creditAppliedCents) : 0,
      disputeCents: user.role === "empresa"
        ? sum(disputed, (p) => p.totalCents ?? p.amountCents)
        : sum(disputed, (p) => p.dailyCents ?? p.amountCents),
      withdrawnCents,
      earnedCents,
    },
    transactions: tx,
    withdrawals: withdrawals.map((w) => ({ ...w })).reverse(),
  };
}

// Notificações derivadas do estado atual (sem inventar eventos), como na demo.
// Ids estáveis por entidade permitem marcar como lida sem aviso eterno.
function buildNotifications(user) {
  const list = [];
  const jobTitle = (id) => db.jobs.get(id)?.title || "Serviço";
  if (user.role === "empresa") {
    for (const a of db.applications.values()) {
      if (a.companyId === user.id && a.status === "pendente") list.push({
        id: `n_${a.id}`, icon: "📥", tab: "candidaturas", title: "Nova candidatura",
        detail: `${db.users.get(a.freelancerId)?.name || "Freelancer"} se candidatou a “${jobTitle(a.jobId)}”.`,
      });
    }
  }
  if (user.role === "freelancer") {
    for (const a of db.applications.values()) {
      if (a.freelancerId !== user.id) continue;
      if (a.status === "aceita") list.push({
        id: `n_${a.id}`, icon: "🎉", tab: "contratos", title: "Candidatura aceita",
        detail: `Você foi contratado(a) para “${jobTitle(a.jobId)}”. Aguarde o código de check-in da empresa.`,
      });
      if (a.status === "recusada" && a.closedReason === "vaga_cancelada") list.push({
        id: `n_${a.id}`, icon: "🚫", tab: "candidaturas", title: "Vaga cancelada pela empresa",
        detail: `A vaga “${jobTitle(a.jobId)}” foi cancelada antes de ser preenchida. Continue explorando novas vagas.`,
      });
      else if (a.status === "recusada" && a.closedReason === "recusada_empresa") list.push({
        id: `n_${a.id}`, icon: "📭", tab: "candidaturas", title: "Candidatura recusada",
        detail: `A empresa recusou sua candidatura para “${jobTitle(a.jobId)}”. Motivo: ${a.rejectReason || DEFAULT_REJECT_REASON}${a.rejectMessage ? ` Mensagem: “${a.rejectMessage}”` : ""}`,
      });
      else if (a.status === "recusada") list.push({
        id: `n_${a.id}`, icon: "📭", tab: "candidaturas", title: "Candidatura não selecionada",
        detail: `A vaga “${jobTitle(a.jobId)}” foi preenchida por outro profissional. Continue explorando novas vagas.`,
      });
    }
  }
  for (const c of db.contracts.values()) {
    if (c.companyId !== user.id && c.freelancerId !== user.id) continue;
    if (c.status === "aguardando_checkin") list.push({
      id: `n_ctr_${c.id}`, icon: "📷", tab: "contratos",
      title: user.role === "empresa" ? "Gere o código de check-in" : "Check-in pendente",
      detail: user.role === "empresa"
        ? `Mostre o código MF- ao freelancer na chegada para “${jobTitle(c.jobId)}”.`
        : `Na chegada, peça o código MF- à empresa para iniciar “${jobTitle(c.jobId)}”.`,
    });
    if (c.status === "em_execucao" && user.role === "empresa") list.push({
      id: `n_exec_${c.id}`, icon: "🛠️", tab: "contratos", title: "Serviço em execução",
      detail: `“${jobTitle(c.jobId)}” começou. Ao terminar, confirme para liberar a diária (simulado).`,
    });
    if (c.status === "aguardando_confirmacao") list.push({
      id: `n_checkout_${c.id}`, icon: "⏳", tab: "contratos",
      title: user.role === "empresa" ? "Confirme a conclusão do serviço" : "Aguardando confirmação da empresa",
      detail: user.role === "empresa"
        ? `O freelancer marcou “${jobTitle(c.jobId)}” como concluído. Confirme ou conteste até ${new Date(c.confirmDeadlineAt).toLocaleString("pt-BR")}; sem resposta, a diária é liberada automaticamente (simulado).`
        : `Você marcou “${jobTitle(c.jobId)}” como concluído. A empresa tem até ${new Date(c.confirmDeadlineAt).toLocaleString("pt-BR")} para confirmar ou contestar; depois disso a diária é liberada automaticamente (simulado).`,
    });
    if (c.status === "em_disputa") list.push({
      id: `n_dispute_${c.id}`, icon: "⚠️", tab: "contratos", title: "Contestação aberta — pagamento congelado",
      detail: user.role === "freelancer"
        ? `A empresa contestou “${jobTitle(c.jobId)}”: ${c.dispute?.reason || ""}. Responda no contrato ou aceite o estorno.`
        : `Sua contestação de “${jobTitle(c.jobId)}” está aberta e o valor segue retido (simulado).`,
    });
    if (c.status === "em_disputa" && c.dispute?.response && user.role === "empresa") list.push({
      id: `n_dispute_resp_${c.id}`, icon: "💬", tab: "contratos", title: "Freelancer respondeu à contestação",
      detail: `Resposta em “${jobTitle(c.jobId)}”: ${c.dispute.response}`,
    });
    if (c.status === "cancelado" && c.cancelledBy && c.cancelledBy !== user.id) list.push({
      id: `n_cancel_${c.id}`, icon: "🚫", tab: "contratos", title: "Contrato cancelado",
      detail: `“${jobTitle(c.jobId)}” foi cancelado antes do check-in. Diária estornada à empresa e taxa convertida em crédito (simulado).`,
    });
    if (c.status === "falta_registrada") list.push({
      id: `n_noshow_${c.id}`, icon: "🚷", tab: "contratos",
      title: user.role === "freelancer" ? "Falta registrada" : "Falta do freelancer registrada",
      detail: user.role === "freelancer"
        ? `A empresa registrou sua falta em “${jobTitle(c.jobId)}”. A falta fica no seu histórico.`
        : `Falta registrada em “${jobTitle(c.jobId)}”: diária estornada e taxa em crédito (simulado).`,
    });
    if (c.status === "concluido" && !db.reviews.some((r) => r.contractId === c.id && r.fromId === user.id)) list.push({
      id: `n_rev_${c.id}`, icon: "⭐", tab: "avaliacoes", title: "Avalie o serviço concluído",
      detail: `Conte como foi “${jobTitle(c.jobId)}” para fortalecer a reputação na plataforma.`,
    });
  }
  if (user.role === "empresa") {
    for (const j of db.jobs.values()) {
      if (j.companyId === user.id && j.status === "aguardando_pagamento") list.push({
        id: `n_jobpay_${j.id}`, icon: "🧾", tab: "vagas", title: "Pagamento simulado pendente",
        detail: `A vaga “${j.title}” ainda não foi publicada: confirme o pagamento simulado em Minhas vagas para ela ficar visível aos freelancers.`,
      });
    }
  }
  for (const p of db.payments.values()) {
    if (p.companyId === user.id && p.paidAt && p.simulatedPixCode && p.status.startsWith("retido")) list.push({
      id: `n_paid_${p.id}`, icon: "✅", tab: "vagas", title: "Pagamento simulado confirmado — vaga publicada",
      detail: `“${jobTitle(p.jobId)}” está aberta para candidaturas e o total está retido em escrow simulado.`,
    });
    if (p.companyId === user.id && p.status === "cancelado_sem_cobranca") list.push({
      id: `n_nopay_${p.id}`, icon: "🚫", tab: "carteira", title: "Vaga cancelada sem cobrança (simulado)",
      detail: `“${jobTitle(p.jobId)}” foi cancelada antes do pagamento simulado: nenhuma cobrança foi feita${p.creditAppliedCents ? " e o crédito reservado foi restaurado" : ""}.`,
    });
    if ((p.companyId === user.id || p.freelancerId === user.id) && p.status.startsWith("liberado")) list.push({
      id: `n_pay_${p.id}`, icon: "💸", tab: "carteira",
      title: p.autoReleased ? "Diária liberada automaticamente (simulado)" : "Pagamento liberado (simulado)",
      detail: p.autoReleased
        ? `Sem confirmação em 48h, a diária de “${jobTitle(db.contracts.get(p.contractId)?.jobId || p.jobId)}” foi liberada ao freelancer (Pix simulado) e a taxa de 10% capturada.`
        : `Diária integral de “${jobTitle(db.contracts.get(p.contractId)?.jobId || p.jobId)}” liberada ao freelancer (Pix simulado); taxa de 10% paga pela empresa.`,
    });
    if (p.companyId === user.id && p.status === "estornado_simulado") list.push({
      id: `n_refund_${p.id}`, icon: "↩️", tab: "carteira", title: "Estorno realizado (simulado)",
      detail: `“${jobTitle(p.jobId)}”: estorno de ${p.refundedCents} centavos${p.creditGeneratedCents ? ` e crédito de ${p.creditGeneratedCents} centavos para a próxima vaga` : ""}. Veja a Carteira.`,
    });
    if (p.companyId === user.id && p.creditGeneratedCents > 0 && p.status !== "estornado_simulado") list.push({
      id: `n_credit_${p.id}`, icon: "🎟️", tab: "carteira", title: "Crédito gerado (simulado)",
      detail: `Você recebeu crédito para abater na próxima vaga. Veja o saldo na Carteira.`,
    });
  }
  const unread = db.messages.filter((m) => m.toId === user.id && !m.readAt);
  if (unread.length) list.push({
    id: `n_msg_${unread[unread.length - 1].id}`, icon: "💬", tab: "mensagens",
    title: "Mensagens não lidas",
    detail: `Você tem ${unread.length} mensagem(ns) não lida(s).`,
  });
  const readIds = db.readNotifications.get(user.id) || new Set();
  return list.filter((n) => !readIds.has(n.id));
}

export const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  const ip = req.socket.remoteAddress || "unknown";
  try {
    if (req.method === "OPTIONS") return send(res, 204, {}, origin);
    if (path === "/api/health") return send(res, 200, { ok: true, service: "meu-free-api" }, origin);

    // ---------- Autenticação ----------
    if (path === "/api/auth/register" && req.method === "POST") {
      if (rateLimited(ip, "register", 10)) return fail(res, 429, "Muitas tentativas. Aguarde um minuto.", origin);
      const { role, name, email, password, document } = await readJson(req);
      if (!["empresa", "freelancer"].includes(role)) return fail(res, 400, "Selecione empresa ou freelancer.", origin);
      if (!name || String(name).trim().length < 3) return fail(res, 400, "Informe o nome completo ou razão social.", origin);
      if (!isEmail(email)) return fail(res, 400, "E-mail inválido.", origin);
      if (!strongPassword(password)) return fail(res, 400, "Senha: mínimo 10 caracteres, com maiúscula, minúscula e número.", origin);
      const doc = validateDocumentForRole(role, document);
      if (!doc.ok) return fail(res, 400, doc.error, origin);
      const emailNorm = String(email).trim().toLowerCase();
      if ([...db.users.values()].some((u) => u.email === emailNorm)) return fail(res, 409, "E-mail já cadastrado.", origin);
      if ([...db.users.values()].some((u) => u.document === doc.digits)) return fail(res, 409, "Documento já cadastrado.", origin);
      const user = {
        id: newId("usr"), role, name: String(name).trim(), email: emailNorm,
        document: doc.digits, documentType: doc.type,
        passwordHash: hashPassword(password),
        // verified=false até KYC/e-mail; no protótipo a conta já pode testar o fluxo.
        verified: false, photoDataUrl: null, createdAt: new Date().toISOString(),
      };
      db.users.set(user.id, user);
      audit(user.id, "auth.register", user.id);
      return send(res, 201, { token: issueToken({ sub: user.id, role }), user: publicUser(user) }, origin);
    }

    if (path === "/api/auth/login" && req.method === "POST") {
      if (rateLimited(ip, "login", 15)) return fail(res, 429, "Muitas tentativas. Aguarde um minuto.", origin);
      const { email, password } = await readJson(req);
      const user = [...db.users.values()].find((u) => u.email === String(email || "").trim().toLowerCase());
      // Mensagem genérica: não revelar se o e-mail existe.
      if (!user || !verifyPassword(String(password || ""), user.passwordHash)) return fail(res, 401, "E-mail ou senha inválidos.", origin);
      audit(user.id, "auth.login", user.id);
      return send(res, 200, { token: issueToken({ sub: user.id, role: user.role }), user: publicUser(user) }, origin);
    }

    const user = authUser(req);
    if (user) processAutoRelease();
    if (path.startsWith("/api/") && path !== "/api/jobs") {
      if (!user) return fail(res, 401, "Faça login para continuar.", origin);
    }
    if (path === "/api/me") return send(res, 200, { user: publicUser(user) }, origin);

    // ---------- Vagas ----------
    if (path === "/api/jobs" && req.method === "GET") {
      // ?mine=1: empresa lista as próprias vagas em qualquer estado (cancelar/estorno).
      if (url.searchParams.get("mine") === "1") {
        if (!user) return fail(res, 401, "Faça login para continuar.", origin);
        if (!requireRole(user, "empresa")) return fail(res, 403, "Somente empresas listam as próprias vagas.", origin);
        const mine = [...db.jobs.values()].filter((j) => j.companyId === user.id)
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
          .map((j) => ({ ...jobView(j), payment: paymentOfJob(j.id) }));
        return send(res, 200, { jobs: mine, total: mine.length }, origin);
      }
      // Público/freelancer: só vagas ABERTAS (aguardando pagamento é invisível).
      // Busca/filtros: ?q=&category=&location=&minDailyCents=&maxDailyCents=&sort=
      const filters = parseJobFilters(url.searchParams);
      if (filters.error) return fail(res, 400, filters.error, origin);
      const open = [...db.jobs.values()].filter((j) => j.status === "aberta");
      const jobs = filterJobs(open, filters).map(jobView);
      return send(res, 200, { jobs, total: jobs.length, filters: jobFacets(open) }, origin);
    }
    if (path === "/api/jobs" && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente empresas publicam vagas.", origin);
      const { title, category, location, description, budgetCents } = await readJson(req);
      if (!title || !category || !location || !description) return fail(res, 400, "Preencha título, categoria, local e descrição.", origin);
      if (!Number.isInteger(budgetCents) || budgetCents <= 0) return fail(res, 400, "Informe um valor válido para a diária.", origin);
      // Taxa de 10% sobre a diária, paga só pela empresa; freelancer recebe a
      // diária integral. A vaga nasce AGUARDANDO PAGAMENTO (não visível para
      // freelancers): só após a empresa confirmar o pagamento SIMULADO ela é
      // publicada e o total entra retido em escrow simulado. O crédito é
      // reservado agora (sai do saldo disponível), consumido de fato na
      // confirmação e restaurado se cancelar antes de pagar.
      const dailyCents = budgetCents;
      const feeCents = feeFor(dailyCents);
      const totalCents = dailyCents + feeCents;
      const creditAppliedCents = consumeCredit(user.id, Math.min(creditBalance(user.id), totalCents));
      const chargedCents = totalCents - creditAppliedCents;
      // Código Pix FICTÍCIO de demonstração — nunca um payload Pix real válido.
      const simulatedPixCode = `SIMULADO-MEU-FREE-${newNonce().slice(0, 12).toUpperCase()}`;
      const job = { id: newId("job"), companyId: user.id, title, category, location, description, budgetCents,
        dailyCents, feeCents, totalCents, creditAppliedCents, chargedCents, simulatedPixCode,
        status: "aguardando_pagamento", createdAt: new Date().toISOString(),
        paidAt: null, publishedAt: null, cancelledAt: null };
      db.jobs.set(job.id, job);
      const payment = { id: newId("pay"), jobId: job.id, contractId: null, companyId: user.id, freelancerId: null,
        amountCents: dailyCents, dailyCents, feeCents, totalCents, creditAppliedCents, chargedCents,
        simulatedPixCode, status: "aguardando_pagamento_simulado", feeStatus: "aguardando_pagamento",
        refundedCents: 0, creditGeneratedCents: 0, releasedCents: 0, feeCapturedCents: 0,
        createdAt: job.createdAt, paidAt: null, releasedAt: null, refundedAt: null, creditGeneratedAt: null, autoReleased: false };
      db.payments.set(payment.id, payment);
      audit(user.id, "job.create_awaiting_simulated_payment", job.id);
      return send(res, 201, { job: { ...jobView(job), payment } }, origin);
    }

    const payJobMatch = path.match(/^\/api\/jobs\/([^/]+)\/pay-simulated$/);
    if (payJobMatch && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente a empresa dona da vaga confirma o pagamento simulado.", origin);
      const job = db.jobs.get(payJobMatch[1]);
      if (!job || job.companyId !== user.id) return fail(res, 404, "Vaga não encontrada.", origin);
      if (job.status !== "aguardando_pagamento")
        return fail(res, 409, job.status === "cancelada"
          ? "Vaga cancelada: não é possível pagar."
          : "Pagamento simulado já confirmado para esta vaga.", origin);
      // Confirmação do pagamento SIMULADO (produção: Pix real via PSP licenciado
      // com webhook assinado confirmando antes de publicar). Só agora a vaga é
      // publicada e o total entra retido em escrow simulado; o crédito
      // reservado é consumido de fato neste momento.
      const now = new Date().toISOString();
      job.status = "aberta";
      job.paidAt = now;
      job.publishedAt = now;
      const payment = paymentOfJob(job.id);
      if (payment) {
        payment.status = "retido_escrow_simulado";
        payment.feeStatus = "retida";
        payment.paidAt = now;
      }
      audit(user.id, "job.simulated_payment_confirmed_published", job.id);
      return send(res, 200, { job: { ...jobView(job), payment } }, origin);
    }

    const cancelJobMatch = path.match(/^\/api\/jobs\/([^/]+)\/cancel$/);
    if (cancelJobMatch && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente a empresa cancela a vaga.", origin);
      const job = db.jobs.get(cancelJobMatch[1]);
      if (!job || job.companyId !== user.id) return fail(res, 404, "Vaga não encontrada.", origin);
      if (!["aguardando_pagamento", "aberta"].includes(job.status))
        return fail(res, 409, "Só é possível cancelar uma vaga aguardando pagamento ou aberta e não preenchida.", origin);
      const awaitingPayment = job.status === "aguardando_pagamento";
      job.status = "cancelada";
      job.cancelledAt = new Date().toISOString();
      for (const a of db.applications.values()) {
        if (a.jobId === job.id && a.status === "pendente")
          rejectApplication(a, "vaga_cancelada", "Vaga cancelada pela empresa");
      }
      const payment = paymentOfJob(job.id);
      if (awaitingPayment) {
        // Cancelou antes de pagar: nenhuma cobrança foi feita (sem estorno,
        // pois nada foi cobrado) e o crédito reservado é restaurado.
        if (payment) {
          payment.status = "cancelado_sem_cobranca";
          payment.feeStatus = "sem_cobranca";
          payment.refundedCents = 0;
          payment.creditGeneratedCents = payment.creditAppliedCents;
          if (payment.creditAppliedCents > 0) {
            grantCredit(payment.companyId, payment.creditAppliedCents, "credito_restaurado_cancelamento_sem_pagamento");
            payment.creditGeneratedAt = job.cancelledAt;
          }
        }
        audit(user.id, "job.cancel_before_payment_no_charge", job.id);
      } else {
        // Vaga publicada e não preenchida: estorno de 100% (diária + taxa), simulado.
        if (payment) refundFull(payment, user.id, "job.cancel_full_refund");
        audit(user.id, "job.cancel", job.id);
      }
      return send(res, 200, { job: { ...jobView(job), payment } }, origin);
    }

    const applyMatch = path.match(/^\/api\/jobs\/([^/]+)\/apply$/);
    if (applyMatch && req.method === "POST") {
      if (!requireRole(user, "freelancer")) return fail(res, 403, "Somente freelancers se candidatam.", origin);
      const job = db.jobs.get(applyMatch[1]);
      if (!job) return fail(res, 404, "Vaga não disponível.", origin);
      if (job.status === "aguardando_pagamento")
        return fail(res, 409, "Vaga aguardando o pagamento simulado da empresa: ainda não foi publicada.", origin);
      if (job.status !== "aberta") return fail(res, 404, "Vaga não disponível.", origin);
      const previous = [...db.applications.values()]
        .find((a) => a.jobId === job.id && a.freelancerId === user.id);
      if (previous?.status === "recusada" && previous.closedReason === "recusada_empresa")
        return fail(res, 409, "Sua candidatura a esta vaga foi recusada pela empresa e não é possível se candidatar novamente.", origin);
      if (previous)
        return fail(res, 409, "Você já se candidatou a esta vaga.", origin);
      const { message } = await readJson(req);
      const app = { id: newId("app"), jobId: job.id, companyId: job.companyId, freelancerId: user.id, message: String(message || "").slice(0, 1000), status: "pendente", closedReason: null, rejectReason: null, rejectMessage: null, rejectedAt: null, createdAt: new Date().toISOString() };
      db.applications.set(app.id, app);
      audit(user.id, "application.create", app.id);
      return send(res, 201, { application: app }, origin);
    }

    if (path === "/api/applications" && req.method === "GET") {
      const list = [...db.applications.values()]
        .filter((a) => user.role === "empresa" ? a.companyId === user.id : a.freelancerId === user.id)
        .map((a) => ({ ...a, jobTitle: db.jobs.get(a.jobId)?.title,
          ...partyView("freelancer", a.freelancerId), ...partyView("company", a.companyId) }));
      return send(res, 200, { applications: list }, origin);
    }

    const acceptMatch = path.match(/^\/api\/applications\/([^/]+)\/accept$/);
    if (acceptMatch && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente a empresa aceita candidaturas.", origin);
      const app = db.applications.get(acceptMatch[1]);
      if (!app || app.companyId !== user.id) return fail(res, 404, "Candidatura não encontrada.", origin);
      if (app.status !== "pendente") return fail(res, 409, "Candidatura já processada.", origin);
      const job = db.jobs.get(app.jobId);
      if (!job) return fail(res, 404, "Vaga não encontrada.", origin);
      if (job.status !== "aberta") return fail(res, 409, "Esta vaga já foi preenchida. Não é possível aceitar outra candidatura.", origin);
      app.status = "aceita"; job.status = "preenchida";
      // As demais candidaturas pendentes da mesma vaga são recusadas automaticamente,
      // para não gerar dois contratos/escrows para um único serviço.
      for (const other of db.applications.values()) {
        if (other.jobId === job.id && other.id !== app.id && other.status === "pendente")
          rejectApplication(other, "vaga_preenchida", "Vaga preenchida por outro profissional");
      }
      const contract = { id: newId("ctr"), jobId: job.id, companyId: user.id, freelancerId: app.freelancerId, status: "aguardando_checkin", createdAt: new Date().toISOString(), checkinAt: null, checkoutAt: null, confirmDeadlineAt: null, completedAt: null, cancelledBy: null, cancelledAt: null, dispute: null, autoReleased: false };
      db.contracts.set(contract.id, contract);
      // O total já estava retido desde a criação da vaga; no aceite a taxa é
      // capturada para a plataforma (cancelamento posterior a converte em crédito).
      // Produção: PSP licenciado (Pix/cartão) com split/escrow e webhooks assinados.
      let payment = paymentOfJob(job.id);
      if (!payment) { // compatibilidade com vagas antigas sem retenção na criação
        const feeCents = feeFor(job.budgetCents);
        payment = { id: newId("pay"), jobId: job.id, contractId: null, companyId: user.id, freelancerId: null,
          amountCents: job.budgetCents, dailyCents: job.budgetCents, feeCents, totalCents: job.budgetCents + feeCents,
          creditAppliedCents: 0, chargedCents: job.budgetCents + feeCents, status: "retido_escrow_simulado",
          feeStatus: "retida", refundedCents: 0, creditGeneratedCents: 0, releasedCents: 0, feeCapturedCents: 0,
          createdAt: new Date().toISOString(), releasedAt: null, refundedAt: null, creditGeneratedAt: null, autoReleased: false };
        db.payments.set(payment.id, payment);
      }
      payment.contractId = contract.id;
      payment.freelancerId = app.freelancerId;
      payment.feeStatus = "capturada_no_aceite";
      audit(user.id, "application.accept", app.id);
      return send(res, 201, { contract: contractView(contract) }, origin);
    }

    const rejectMatch = path.match(/^\/api\/applications\/([^/]+)\/reject$/);
    if (rejectMatch && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente a empresa recusa candidaturas.", origin);
      const app = db.applications.get(rejectMatch[1]);
      // Outra empresa/terceiro: 404 sem vazar a existência da candidatura.
      if (!app || app.companyId !== user.id) return fail(res, 404, "Candidatura não encontrada.", origin);
      if (app.status !== "pendente")
        return fail(res, 409, "Só é possível recusar uma candidatura pendente.", origin);
      const body = await readJson(req).catch(() => ({}));
      const reason = String(body.reason || "").trim();
      const message = String(body.message || "").trim();
      if (reason.length > 120) return fail(res, 400, "Motivo muito longo (máximo 120 caracteres).", origin);
      if (message.length > 280) return fail(res, 400, "Mensagem muito longa (máximo 280 caracteres).", origin);
      // Recusa manual: vaga segue aberta, escrow/taxa/crédito intactos e as
      // demais candidaturas não são afetadas.
      rejectApplication(app, "recusada_empresa", reason || DEFAULT_REJECT_REASON, message || null);
      audit(user.id, "application.reject", app.id);
      return send(res, 200, { application: { ...app, jobTitle: db.jobs.get(app.jobId)?.title,
        ...partyView("freelancer", app.freelancerId), ...partyView("company", app.companyId) } }, origin);
    }

    // ---------- Contratos, QR check-in e pagamento ----------
    if (path === "/api/contracts" && req.method === "GET") {
      const list = [...db.contracts.values()]
        .filter((c) => c.companyId === user.id || c.freelancerId === user.id)
        .map(contractView);
      return send(res, 200, { contracts: list }, origin);
    }

    const qrMatch = path.match(/^\/api\/contracts\/([^/]+)\/checkin-token$/);
    if (qrMatch && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente a empresa gera o QR de check-in.", origin);
      const contract = db.contracts.get(qrMatch[1]);
      if (!contract || contract.companyId !== user.id) return fail(res, 404, "Contrato não encontrado.", origin);
      if (contract.status !== "aguardando_checkin") return fail(res, 409, "Check-in não está pendente para este contrato.", origin);
      // QR seguro: token assinado + nonce de uso único + validade curta (5 min)
      // + vinculado ao contrato E ao freelancer contratado. Foto/print do QR
      // expira rápido e não pode ser reutilizado (anti-replay).
      const nonce = newNonce();
      db.checkinNonces.set(nonce, { contractId: contract.id, freelancerId: contract.freelancerId, usedAt: null });
      // Prefixo MF- identifica o código do Meu Free (mesmo formato da demo);
      // o QR carrega o código completo e o check-in aceita com ou sem prefixo.
      const token = "MF-" + issueToken({ purpose: "checkin", contractId: contract.id, freelancerId: contract.freelancerId, nonce }, 5 * 60);
      const qrSvg = await QRCode.toString(token, { type: "svg", margin: 1, width: 260 });
      audit(user.id, "checkin.token_issued", contract.id);
      return send(res, 200, { token, qrSvg, expiresInSeconds: 300 }, origin);
    }

    if (path === "/api/checkin" && req.method === "POST") {
      if (rateLimited(ip, "checkin", 20)) return fail(res, 429, "Muitas tentativas de check-in.", origin);
      if (!requireRole(user, "freelancer")) return fail(res, 403, "Somente o freelancer contratado faz check-in.", origin);
      const { token } = await readJson(req);
      const payload = verifyToken(String(token || "").trim().replace(/^MF-/i, ""));
      if (!payload || payload.purpose !== "checkin") return fail(res, 400, "QR inválido ou expirado. Peça um novo à empresa.", origin);
      if (payload.freelancerId !== user.id) return fail(res, 403, "Este QR foi emitido para outro freelancer.", origin);
      const record = db.checkinNonces.get(payload.nonce);
      if (!record || record.usedAt) return fail(res, 409, "Este QR já foi utilizado.", origin);
      const contract = db.contracts.get(payload.contractId);
      if (!contract || contract.freelancerId !== user.id || contract.status !== "aguardando_checkin")
        return fail(res, 409, "Contrato não está aguardando check-in.", origin);
      record.usedAt = new Date().toISOString();
      contract.status = "em_execucao";
      contract.checkinAt = record.usedAt;
      audit(user.id, "checkin.completed", contract.id);
      return send(res, 200, { contract: contractView(contract), message: "Check-in confirmado. Serviço iniciado." }, origin);
    }

    // Ações do contrato: cancelar, falta, checkout, confirmar, contestar.
    // Terceiro sem vínculo recebe 404 (não vaza existência); transição
    // inválida recebe 409 com mensagem clara.
    const contractAction = path.match(/^\/api\/contracts\/([^/]+)\/(cancel|no-show|checkout|complete|dispute|dispute\/respond|dispute\/withdraw|dispute\/accept-refund)$/);
    if (contractAction && req.method === "POST") {
      const contract = db.contracts.get(contractAction[1]);
      const action = contractAction[2];
      if (!contract || (contract.companyId !== user.id && contract.freelancerId !== user.id))
        return fail(res, 404, "Contrato não encontrado.", origin);
      const payment = paymentOfContract(contract.id);
      const isCompany = contract.companyId === user.id;
      const body = await readJson(req).catch(() => ({}));

      if (action === "cancel") {
        if (contract.status !== "aguardando_checkin")
          return fail(res, 409, "Só é possível cancelar antes do check-in.", origin);
        contract.status = "cancelado";
        contract.cancelledBy = user.id;
        contract.cancelledAt = new Date().toISOString();
        contract.cancelReason = String(body.reason || "").trim().slice(0, 500) || null;
        if (payment) refundDailyFeeToCredit(payment, user.id, "contract.cancel_refund_credit");
        audit(user.id, "contract.cancel", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "no-show") {
        if (!isCompany) return fail(res, 403, "Somente a empresa registra falta.", origin);
        if (contract.status !== "aguardando_checkin")
          return fail(res, 409, "Falta só pode ser registrada aguardando check-in.", origin);
        contract.status = "falta_registrada";
        contract.noShowAt = new Date().toISOString();
        if (payment) refundDailyFeeToCredit(payment, user.id, "contract.no_show_refund_credit");
        audit(user.id, "contract.no_show", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "checkout") {
        if (isCompany) return fail(res, 403, "Somente o freelancer marca o serviço como concluído.", origin);
        if (contract.status !== "em_execucao")
          return fail(res, 409, "Serviço precisa estar em execução para concluir.", origin);
        contract.status = "aguardando_confirmacao";
        contract.checkoutAt = new Date().toISOString();
        contract.confirmDeadlineAt = new Date(Date.now() + CONFIRM_WINDOW_MS).toISOString();
        audit(user.id, "contract.checkout", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "complete") {
        if (!isCompany) return fail(res, 403, "Somente a empresa confirma a conclusão.", origin);
        if (!["em_execucao", "aguardando_confirmacao"].includes(contract.status))
          return fail(res, 409, contract.status === "em_disputa"
            ? "Contrato em disputa: retire a contestação para liberar."
            : "Serviço precisa estar em execução ou aguardando confirmação.", origin);
        releasePayment(contract, payment, user.id, false);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "dispute") {
        if (!isCompany) return fail(res, 403, "Somente a empresa contesta a conclusão.", origin);
        if (contract.status !== "aguardando_confirmacao")
          return fail(res, 409, "Contestação só dentro do prazo de 48h após o checkout.", origin);
        const reason = String(body.reason || "").trim();
        if (reason.length < 5) return fail(res, 400, "Descreva o motivo da contestação.", origin);
        contract.status = "em_disputa";
        contract.dispute = { reason: reason.slice(0, 1000), openedAt: new Date().toISOString(),
          openedBy: user.id, response: null, respondedAt: null };
        audit(user.id, "contract.dispute_open", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "dispute/respond") {
        if (isCompany) return fail(res, 403, "Somente o freelancer responde à contestação.", origin);
        if (contract.status !== "em_disputa") return fail(res, 409, "Contrato não está em disputa.", origin);
        const response = String(body.response || "").trim();
        if (response.length < 2) return fail(res, 400, "Escreva sua resposta à contestação.", origin);
        contract.dispute.response = response.slice(0, 1000);
        contract.dispute.respondedAt = new Date().toISOString();
        audit(user.id, "contract.dispute_respond", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "dispute/withdraw") {
        if (!isCompany) return fail(res, 403, "Somente a empresa retira a contestação.", origin);
        if (contract.status !== "em_disputa") return fail(res, 409, "Contrato não está em disputa.", origin);
        contract.dispute.withdrawnAt = new Date().toISOString();
        releasePayment(contract, payment, user.id, false);
        audit(user.id, "contract.dispute_withdraw_release", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
      if (action === "dispute/accept-refund") {
        if (isCompany) return fail(res, 403, "Somente o freelancer aceita o estorno.", origin);
        if (contract.status !== "em_disputa") return fail(res, 409, "Contrato não está em disputa.", origin);
        contract.status = "cancelado";
        contract.cancelledBy = user.id;
        contract.cancelledAt = new Date().toISOString();
        contract.cancelReason = "estorno_aceito_em_disputa";
        if (payment) refundDailyFeeToCredit(payment, user.id, "contract.dispute_refund_accepted");
        audit(user.id, "contract.dispute_accept_refund", contract.id);
        return send(res, 200, { contract: contractView(contract) }, origin);
      }
    }

    if (path === "/api/payments" && req.method === "GET") {
      const list = [...db.payments.values()]
        .filter((p) => p.companyId === user.id || p.freelancerId === user.id)
        .map(paymentView);
      return send(res, 200, { payments: list }, origin);
    }

    // ---------- Perfil, financeiro, avaliações e notificações (paridade com a demo) ----------
    if (path === "/api/profile" && req.method === "GET") {
      return send(res, 200, { user: publicUser(user), stats: profileStats(user) }, origin);
    }
    if (path === "/api/profile/photo" && req.method === "POST") {
      if (rateLimited(ip, "profile-photo", 20)) return fail(res, 429, "Muitas tentativas. Aguarde um minuto.", origin);
      // Só o dono altera a própria foto (a rota não recebe id de outro usuário).
      // Cliente redimensiona p/ ~256px; servidor valida mime/tamanho/assinatura.
      // Armazenamento em memória neste protótipo: some ao reiniciar o servidor.
      const body = await readJson(req, 400_000);
      const photo = validatePhotoDataUrl(body.photoDataUrl ?? null);
      if (!photo.ok) return fail(res, 400, photo.error, origin);
      user.photoDataUrl = photo.photoDataUrl;
      audit(user.id, photo.photoDataUrl ? "profile.photo_set" : "profile.photo_removed", user.id);
      return send(res, 200, { user: publicUser(user) }, origin);
    }

    if (path === "/api/finance" && req.method === "GET") {
      const payments = [...db.payments.values()]
        .filter((p) => p.companyId === user.id || p.freelancerId === user.id)
        .map(paymentView);
      const held = payments.filter((p) => p.status.startsWith("retido"));
      const pendingPay = payments.filter((p) => p.status === "aguardando_pagamento_simulado");
      // Pendente de pagamento e cancelado sem cobrança NÃO são movimentação.
      const moved = payments.filter((p) => !["aguardando_pagamento_simulado", "cancelado_sem_cobranca"].includes(p.status));
      const released = payments.filter((p) => p.status.startsWith("liberado"));
      const refunded = payments.filter((p) => p.status === "estornado_simulado");
      const sumBy = (list, f) => list.reduce((s, p) => s + (f(p) || 0), 0);
      // Escrow SIMULADO: nenhum dinheiro real é movimentado neste protótipo.
      return send(res, 200, {
        simulated: true,
        feeRate: FEE_RATE,
        totals: {
          heldCents: sumBy(held, (p) => p.totalCents ?? p.amountCents), heldCount: held.length,
          releasedCents: sumBy(released, (p) => p.releasedCents ?? p.amountCents), releasedCount: released.length,
          feeCapturedCents: sumBy(payments, (p) => p.feeCapturedCents),
          refundedCents: sumBy(refunded, (p) => p.refundedCents), refundedCount: refunded.length,
          creditGeneratedCents: sumBy(payments, (p) => p.creditGeneratedCents),
          creditBalanceCents: user.role === "empresa" ? creditBalance(user.id) : 0,
          pendingPaymentCents: sumBy(pendingPay, (p) => p.chargedCents), pendingPaymentCount: pendingPay.length,
          creditReservedCents: sumBy(pendingPay, (p) => p.creditAppliedCents),
          movedCents: sumBy(moved, (p) => p.totalCents ?? p.amountCents), count: moved.length,
        },
        credits: user.role === "empresa" ? db.credits.filter((c) => c.companyId === user.id) : [],
        payments,
      }, origin);
    }


    if (path === "/api/wallet" && req.method === "GET") {
      return send(res, 200, walletView(user), origin);
    }
    if (path === "/api/wallet/withdraw" && req.method === "POST") {
      if (rateLimited(ip, "withdraw", 10)) return fail(res, 429, "Muitas tentativas de saque. Aguarde um minuto.", origin);
      const { amountCents, pixKey } = await readJson(req);
      if (!Number.isInteger(amountCents) || amountCents <= 0)
        return fail(res, 400, "Informe um valor de saque maior que zero.", origin);
      const keyType = pixKeyType(pixKey);
      if (!keyType)
        return fail(res, 400, "Chave Pix inválida. Use e-mail, telefone, CPF/CNPJ ou chave aleatória.", origin);
      const available = walletView(user).balances.availableCents;
      if (amountCents > available)
        return fail(res, 409, "Valor acima do saldo disponível para saque.", origin);
      // Saque SIMULADO: nenhum Pix real é enviado. Produção: PSP licenciado,
      // chave do titular verificado (KYC), limites e antifraude.
      const withdrawal = { id: newId("wdr"), userId: user.id, amountCents,
        pixKeyType: keyType, pixKeyMasked: maskPixKey(pixKey),
        status: "concluido_simulado", createdAt: new Date().toISOString() };
      db.withdrawals.push(withdrawal);
      audit(user.id, "wallet.withdraw_simulated", withdrawal.id);
      return send(res, 201, { withdrawal, wallet: walletView(user) }, origin);
    }

    if (path === "/api/reviews" && req.method === "GET") {
      const pending = [...db.contracts.values()]
        .filter((c) => (c.companyId === user.id || c.freelancerId === user.id) && c.status === "concluido"
          && !db.reviews.some((r) => r.contractId === c.id && r.fromId === user.id))
        .map((c) => ({
          contractId: c.id,
          jobTitle: db.jobs.get(c.jobId)?.title,
          counterpartName: db.users.get(c.companyId === user.id ? c.freelancerId : c.companyId)?.name,
        }));
      return send(res, 200, {
        received: db.reviews.filter((r) => r.toId === user.id).map(reviewView),
        given: db.reviews.filter((r) => r.fromId === user.id).map(reviewView),
        pending,
      }, origin);
    }
    if (path === "/api/reviews" && req.method === "POST") {
      const { contractId, rating, comment } = await readJson(req);
      const contract = db.contracts.get(contractId);
      // Terceiro sem vínculo não enxerga o contrato (404, sem vazar existência).
      if (!contract || (contract.companyId !== user.id && contract.freelancerId !== user.id))
        return fail(res, 404, "Contrato não encontrado.", origin);
      if (contract.status !== "concluido")
        return fail(res, 409, "Só é possível avaliar após a conclusão do serviço.", origin);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5)
        return fail(res, 400, "Escolha uma nota de 1 a 5 estrelas.", origin);
      if (db.reviews.some((r) => r.contractId === contract.id && r.fromId === user.id))
        return fail(res, 409, "Você já avaliou este contrato.", origin);
      const review = {
        id: newId("rev"), contractId: contract.id, fromId: user.id,
        toId: contract.companyId === user.id ? contract.freelancerId : contract.companyId,
        rating, comment: String(comment || "").trim().slice(0, 500),
        createdAt: new Date().toISOString(),
      };
      db.reviews.push(review);
      audit(user.id, "review.create", review.id);
      return send(res, 201, { review: reviewView(review) }, origin);
    }

    if (path === "/api/notifications" && req.method === "GET") {
      return send(res, 200, { notifications: buildNotifications(user) }, origin);
    }
    if (path === "/api/notifications/read" && req.method === "POST") {
      const body = await readJson(req);
      const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
      if (!db.readNotifications.has(user.id)) db.readNotifications.set(user.id, new Set());
      const read = db.readNotifications.get(user.id);
      for (const id of ids.slice(0, 200)) read.add(String(id).slice(0, 100));
      return send(res, 200, { ok: true, read: read.size, notifications: buildNotifications(user) }, origin);
    }

    // ---------- Mensagens ----------
    if (path === "/api/messages" && req.method === "GET") {
      const list = db.messages
        .filter((m) => m.fromId === user.id || m.toId === user.id)
        .map((m) => ({ ...m, fromName: db.users.get(m.fromId)?.name,
          fromPhotoUrl: db.users.get(m.fromId)?.photoDataUrl || null,
          toName: db.users.get(m.toId)?.name }));
      return send(res, 200, { messages: list }, origin);
    }
    if (path === "/api/messages/read" && req.method === "POST") {
      const now = new Date().toISOString();
      for (const m of db.messages) if (m.toId === user.id && !m.readAt) m.readAt = now;
      return send(res, 200, { ok: true, unread: db.messages.filter((m) => m.toId === user.id && !m.readAt).length }, origin);
    }
    if (path === "/api/messages" && req.method === "POST") {
      const { toUserId, body } = await readJson(req);
      const to = db.users.get(toUserId);
      if (!to || to.id === user.id) return fail(res, 400, "Destinatário inválido.", origin);
      if (to.role === user.role) return fail(res, 400, "Mensagens são entre empresa e freelancer.", origin);
      const text = String(body || "").trim();
      if (!text || text.length > 2000) return fail(res, 400, "Mensagem vazia ou longa demais.", origin);
      const msg = { id: newId("msg"), fromId: user.id, toId: to.id, body: text, createdAt: new Date().toISOString(), readAt: null };
      db.messages.push(msg);
      return send(res, 201, { message: { ...msg, fromName: user.name, fromPhotoUrl: user.photoDataUrl || null, toName: to.name } }, origin);
    }

    if (path === "/api/dashboard" && req.method === "GET") {
      const mine = (c) => c.companyId === user.id || c.freelancerId === user.id;
      return send(res, 200, {
        role: user.role,
        openJobs: [...db.jobs.values()].filter((j) => j.status === "aberta" && (user.role === "freelancer" || j.companyId === user.id)).length,
        applications: [...db.applications.values()].filter((a) => user.role === "empresa" ? a.companyId === user.id : a.freelancerId === user.id).length,
        activeContracts: [...db.contracts.values()].filter((c) => mine(c) && ACTIVE_CONTRACT.includes(c.status)).length,
        paymentsHeldCents: [...db.payments.values()].filter((p) => mine(p) && p.status.startsWith("retido")).reduce((s, p) => s + (p.totalCents ?? p.amountCents), 0),
        creditBalanceCents: user.role === "empresa" ? creditBalance(user.id) : 0,
        pendingPayments: user.role === "empresa"
          ? [...db.jobs.values()].filter((j) => j.companyId === user.id && j.status === "aguardando_pagamento").length : 0,
        messages: db.messages.filter((m) => m.toId === user.id && !m.readAt).length,
      }, origin);
    }

    return fail(res, 404, "Rota não encontrada.", origin);
  } catch (err) {
    if (err.message === "payload_too_large") return fail(res, 413, "Conteúdo muito grande.", origin);
    console.error(err);
    return fail(res, 500, "Erro interno. Tente novamente.", origin);
  }
});

if (process.env.NODE_ENV !== "test") {
  server.listen(PORT, () => console.log(`API Meu Free em http://localhost:${PORT} (health: /api/health)`));
}
