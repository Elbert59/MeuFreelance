import http from "node:http";
import QRCode from "qrcode";
import { db, audit, publicUser } from "./store.js";
import { issueToken, verifyToken, hashPassword, verifyPassword, newId, newNonce } from "./security.js";
import { validateDocumentForRole, isEmail, strongPassword } from "./validation.js";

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

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("payload_too_large");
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

const jobView = (job) => ({ ...job, companyName: db.users.get(job.companyId)?.name || "Empresa" });
const contractView = (c) => ({
  ...c,
  jobTitle: db.jobs.get(c.jobId)?.title,
  companyName: db.users.get(c.companyId)?.name,
  freelancerName: db.users.get(c.freelancerId)?.name,
  payment: [...db.payments.values()].find((p) => p.contractId === c.id) || null,
});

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
        verified: false, createdAt: new Date().toISOString(),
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
    if (path.startsWith("/api/") && path !== "/api/jobs") {
      if (!user) return fail(res, 401, "Faça login para continuar.", origin);
    }
    if (path === "/api/me") return send(res, 200, { user: publicUser(user) }, origin);

    // ---------- Vagas ----------
    if (path === "/api/jobs" && req.method === "GET") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const jobs = [...db.jobs.values()]
        .filter((j) => j.status === "aberta")
        .filter((j) => !q || `${j.title} ${j.category} ${j.location}`.toLowerCase().includes(q))
        .map(jobView);
      return send(res, 200, { jobs }, origin);
    }
    if (path === "/api/jobs" && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente empresas publicam vagas.", origin);
      const { title, category, location, description, budgetCents } = await readJson(req);
      if (!title || !category || !location || !description) return fail(res, 400, "Preencha título, categoria, local e descrição.", origin);
      if (!Number.isInteger(budgetCents) || budgetCents <= 0) return fail(res, 400, "Informe um valor válido para o serviço.", origin);
      const job = { id: newId("job"), companyId: user.id, title, category, location, description, budgetCents, status: "aberta", createdAt: new Date().toISOString() };
      db.jobs.set(job.id, job);
      audit(user.id, "job.create", job.id);
      return send(res, 201, { job: jobView(job) }, origin);
    }

    const applyMatch = path.match(/^\/api\/jobs\/([^/]+)\/apply$/);
    if (applyMatch && req.method === "POST") {
      if (!requireRole(user, "freelancer")) return fail(res, 403, "Somente freelancers se candidatam.", origin);
      const job = db.jobs.get(applyMatch[1]);
      if (!job || job.status !== "aberta") return fail(res, 404, "Vaga não disponível.", origin);
      if ([...db.applications.values()].some((a) => a.jobId === job.id && a.freelancerId === user.id))
        return fail(res, 409, "Você já se candidatou a esta vaga.", origin);
      const { message } = await readJson(req);
      const app = { id: newId("app"), jobId: job.id, companyId: job.companyId, freelancerId: user.id, message: String(message || "").slice(0, 1000), status: "pendente", createdAt: new Date().toISOString() };
      db.applications.set(app.id, app);
      audit(user.id, "application.create", app.id);
      return send(res, 201, { application: app }, origin);
    }

    if (path === "/api/applications" && req.method === "GET") {
      const list = [...db.applications.values()]
        .filter((a) => user.role === "empresa" ? a.companyId === user.id : a.freelancerId === user.id)
        .map((a) => ({ ...a, jobTitle: db.jobs.get(a.jobId)?.title, freelancerName: db.users.get(a.freelancerId)?.name, companyName: db.users.get(a.companyId)?.name }));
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
        if (other.jobId === job.id && other.id !== app.id && other.status === "pendente") other.status = "recusada";
      }
      const contract = { id: newId("ctr"), jobId: job.id, companyId: user.id, freelancerId: app.freelancerId, status: "aguardando_checkin", createdAt: new Date().toISOString(), checkinAt: null, completedAt: null };
      db.contracts.set(contract.id, contract);
      // Pagamento retido (escrow) SIMULADO. Produção: PSP licenciado (Pix/cartão)
      // com split/escrow, webhooks assinados e idempotency-key — nunca guarde cartão.
      const payment = { id: newId("pay"), contractId: contract.id, companyId: user.id, freelancerId: app.freelancerId, amountCents: job.budgetCents, status: "retido_escrow_simulado", createdAt: new Date().toISOString(), releasedAt: null };
      db.payments.set(payment.id, payment);
      audit(user.id, "application.accept", app.id);
      return send(res, 201, { contract: contractView(contract) }, origin);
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
      const token = issueToken({ purpose: "checkin", contractId: contract.id, freelancerId: contract.freelancerId, nonce }, 5 * 60);
      const qrSvg = await QRCode.toString(token, { type: "svg", margin: 1, width: 260 });
      audit(user.id, "checkin.token_issued", contract.id);
      return send(res, 200, { token, qrSvg, expiresInSeconds: 300 }, origin);
    }

    if (path === "/api/checkin" && req.method === "POST") {
      if (rateLimited(ip, "checkin", 20)) return fail(res, 429, "Muitas tentativas de check-in.", origin);
      if (!requireRole(user, "freelancer")) return fail(res, 403, "Somente o freelancer contratado faz check-in.", origin);
      const { token } = await readJson(req);
      const payload = verifyToken(String(token || "").trim());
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

    const completeMatch = path.match(/^\/api\/contracts\/([^/]+)\/complete$/);
    if (completeMatch && req.method === "POST") {
      if (!requireRole(user, "empresa")) return fail(res, 403, "Somente a empresa conclui o serviço.", origin);
      const contract = db.contracts.get(completeMatch[1]);
      if (!contract || contract.companyId !== user.id) return fail(res, 404, "Contrato não encontrado.", origin);
      if (contract.status !== "em_execucao") return fail(res, 409, "Serviço precisa estar em execução (check-in feito).", origin);
      contract.status = "concluido";
      contract.completedAt = new Date().toISOString();
      const payment = [...db.payments.values()].find((p) => p.contractId === contract.id);
      if (payment) { payment.status = "liberado_simulado"; payment.releasedAt = contract.completedAt; }
      audit(user.id, "contract.complete_payment_released", contract.id);
      return send(res, 200, { contract: contractView(contract) }, origin);
    }

    if (path === "/api/payments" && req.method === "GET") {
      const list = [...db.payments.values()]
        .filter((p) => p.companyId === user.id || p.freelancerId === user.id)
        .map((p) => ({ ...p, jobTitle: db.jobs.get(db.contracts.get(p.contractId)?.jobId)?.title, freelancerName: db.users.get(p.freelancerId)?.name, companyName: db.users.get(p.companyId)?.name }));
      return send(res, 200, { payments: list }, origin);
    }

    // ---------- Mensagens ----------
    if (path === "/api/messages" && req.method === "GET") {
      const list = db.messages
        .filter((m) => m.fromId === user.id || m.toId === user.id)
        .map((m) => ({ ...m, fromName: db.users.get(m.fromId)?.name, toName: db.users.get(m.toId)?.name }));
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
      return send(res, 201, { message: { ...msg, fromName: user.name, toName: to.name } }, origin);
    }

    if (path === "/api/dashboard" && req.method === "GET") {
      const mine = (c) => c.companyId === user.id || c.freelancerId === user.id;
      return send(res, 200, {
        role: user.role,
        openJobs: [...db.jobs.values()].filter((j) => j.status === "aberta" && (user.role === "freelancer" || j.companyId === user.id)).length,
        applications: [...db.applications.values()].filter((a) => user.role === "empresa" ? a.companyId === user.id : a.freelancerId === user.id).length,
        activeContracts: [...db.contracts.values()].filter((c) => mine(c) && c.status !== "concluido").length,
        paymentsHeldCents: [...db.payments.values()].filter((p) => mine(p) && p.status.startsWith("retido")).reduce((s, p) => s + p.amountCents, 0),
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
