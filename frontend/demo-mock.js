// DEMO EM ARQUIVO ÚNICO: simula a API no próprio navegador (localStorage),
// para testar o layout sem servidor. O projeto real usa frontend/ + backend/ separados.
// Este arquivo é a fonte do mock embutido na demo (gerada por scripts/build-demo.mjs)
// e espelha as rotas/regras do backend para manter a paridade.
// Não use dados reais aqui: é só uma simulação local.
(function () {
  try { localStorage.setItem("__t", "1"); localStorage.removeItem("__t"); }
  catch (e) {
    const mem = {};
    Object.defineProperty(window, "localStorage", { value: {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v); },
      removeItem: (k) => { delete mem[k]; },
    }});
  }
  const KEY = "meuFreeDemoDbV1";
  const uid = (p) => p + "_" + Math.random().toString(36).slice(2, 10);
  const digits = (v) => String(v || "").replace(/\D/g, "");
  function validCPF(v){const c=digits(v);if(c.length!==11||/^(\d)\1{10}$/.test(c))return false;
    const chk=(l)=>{let s=0;for(let i=0;i<l;i++)s+=+c[i]*(l+1-i);const r=(s*10)%11;return (r===10?0:r)===+c[l]};return chk(9)&&chk(10)}
  function validCNPJ(v){const c=digits(v);if(c.length!==14||/^(\d)\1{13}$/.test(c))return false;
    const chk=(l)=>{let s=0,w=l-7;for(let i=0;i<l;i++){s+=+c[i]*w--;if(w<2)w=9}const r=s%11;return (r<2?0:11-r)===+c[l]};return chk(12)&&chk(13)}

  function seed() {
    const empresa = { id: "usr_empresa_demo", role: "empresa", name: "Empresa Demo Ltda", email: "empresa@demo.com", password: "Demo@12345", document: "11222333000181", documentType: "CNPJ" };
    const freelancer = { id: "usr_freelancer_demo", role: "freelancer", name: "Freelancer Demo", email: "freelancer@demo.com", password: "Demo@12345", document: "52998224725", documentType: "CPF" };
    return {
      users: [empresa, freelancer],
      jobs: [
        { id: uid("job"), companyId: empresa.id, title: "Instalação de rede e cabeamento", category: "Tecnologia", location: "São Paulo/SP — presencial", budgetCents: 85000, description: "Instalar e testar 12 pontos de rede. Check-in por QR code na chegada.", status: "aberta" },
        { id: uid("job"), companyId: empresa.id, title: "Design de landing page", category: "Design", location: "Remoto", budgetCents: 120000, description: "Landing page responsiva com identidade visual existente.", status: "aberta" },
        { id: uid("job"), companyId: empresa.id, title: "Manutenção elétrica preventiva", category: "Manutenção", location: "Campinas/SP — presencial", budgetCents: 60000, description: "Inspeção de quadro elétrico e relatório fotográfico.", status: "aberta" },
      ],
      applications: [], contracts: [], payments: [], messages: [], reviews: [], nonces: {}, readNotifications: {},
    };
  }
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
  // Validação mínima de formato: JSON válido mas com formato errado (ex.: lista ou
  // texto) não pode travar a demo — nesse caso recomeça do seed de demonstração.
  if (!db || typeof db !== "object" || Array.isArray(db)) db = seed();
  // Migração defensiva: bancos salvos por versões anteriores não têm as coleções novas.
  ["users", "jobs", "applications", "contracts", "payments", "messages", "reviews"]
    .forEach((k) => { if (!Array.isArray(db[k])) db[k] = []; });
  if (!db.users.length) { const fresh = seed(); db.users = fresh.users; if (!db.jobs.length) db.jobs = fresh.jobs; }
  if (!db.nonces || typeof db.nonces !== "object" || Array.isArray(db.nonces)) db.nonces = {};
  if (!db.readNotifications || typeof db.readNotifications !== "object" || Array.isArray(db.readNotifications)) db.readNotifications = {};
  // Mensagens antigas (sem flag de leitura) contam como lidas, para não gerar aviso eterno.
  db.messages.forEach((m) => { if (m && m.readAt === undefined) m.readAt = m.createdAt || new Date().toISOString(); });
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
  save();

  const pub = (u) => u && ({ id: u.id, role: u.role, name: u.name, email: u.email, documentType: u.documentType, documentMasked: "***" + u.document.slice(-4) });
  const userById = (id) => db.users.find((u) => u.id === id);
  const jobView = (j) => ({ ...j, companyName: userById(j.companyId)?.name || "Empresa" });
  const contractView = (c) => ({ ...c, jobTitle: db.jobs.find((j) => j.id === c.jobId)?.title,
    companyName: userById(c.companyId)?.name, freelancerName: userById(c.freelancerId)?.name,
    payment: db.payments.find((p) => p.contractId === c.id) || null });
  const reply = (status, data) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(data) });
  const err = (status, error) => reply(status, { error });

  const realFetch = window.fetch.bind(window);
  window.fetch = function (url, options = {}) {
    const u = String(url);
    if (!u.includes("/api/")) return realFetch(url, options);
    const path = u.split("/api/")[1].split("?")[0];
    const query = new URLSearchParams(u.split("?")[1] || "");
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : {};
    const auth = (options.headers?.Authorization || "").replace("Bearer ", "");
    const me = userById(auth);

    if (path === "auth/register" && method === "POST") {
      const { role, name, email, password, document } = body;
      if (!name || name.trim().length < 3) return err(400, "Informe o nome completo ou razão social.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email || "")) return err(400, "E-mail inválido.");
      if (!(password?.length >= 10 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password)))
        return err(400, "Senha: mínimo 10 caracteres, com maiúscula, minúscula e número.");
      let type = null;
      if (role === "empresa") { if (!validCNPJ(document)) return err(400, "Empresa deve informar um CNPJ válido."); type = "CNPJ"; }
      else if (validCPF(document)) type = "CPF";
      else if (validCNPJ(document)) type = "CNPJ";
      else return err(400, "Freelancer deve informar um CPF ou CNPJ válido.");
      if (db.users.some((x) => x.email === email.trim().toLowerCase())) return err(409, "E-mail já cadastrado.");
      if (db.users.some((x) => x.document === digits(document))) return err(409, "Documento já cadastrado.");
      const user = { id: uid("usr"), role, name: name.trim(), email: email.trim().toLowerCase(), password, document: digits(document), documentType: type };
      db.users.push(user); save();
      return reply(201, { token: user.id, user: pub(user) });
    }
    if (path === "auth/login" && method === "POST") {
      const user = db.users.find((x) => x.email === String(body.email || "").trim().toLowerCase());
      if (!user || user.password !== body.password) return err(401, "E-mail ou senha inválidos.");
      return reply(200, { token: user.id, user: pub(user) });
    }
    if (path === "jobs" && method === "GET") {
      const q = (query.get("q") || "").toLowerCase();
      return reply(200, { jobs: db.jobs.filter((j) => j.status === "aberta")
        .filter((j) => !q || `${j.title} ${j.category} ${j.location}`.toLowerCase().includes(q)).map(jobView) });
    }
    if (!me) return err(401, "Faça login para continuar.");
    if (path === "me") return reply(200, { user: pub(me) });
    if (path === "dashboard") {
      const mine = (c) => c.companyId === me.id || c.freelancerId === me.id;
      return reply(200, { role: me.role,
        openJobs: db.jobs.filter((j) => j.status === "aberta" && (me.role === "freelancer" || j.companyId === me.id)).length,
        applications: db.applications.filter((a) => me.role === "empresa" ? a.companyId === me.id : a.freelancerId === me.id).length,
        activeContracts: db.contracts.filter((c) => mine(c) && c.status !== "concluido").length,
        paymentsHeldCents: db.payments.filter((p) => mine(p) && p.status.startsWith("retido")).reduce((s, p) => s + p.amountCents, 0),
        messages: db.messages.filter((m) => m.toId === me.id && !m.readAt).length });
    }
    if (path === "jobs" && method === "POST") {
      if (me.role !== "empresa") return err(403, "Somente empresas publicam vagas.");
      if (!body.title || !body.category || !body.location || !body.description) return err(400, "Preencha título, categoria, local e descrição.");
      if (!Number.isInteger(body.budgetCents) || body.budgetCents <= 0) return err(400, "Informe um valor válido.");
      const job = { id: uid("job"), companyId: me.id, title: body.title, category: body.category, location: body.location, description: body.description, budgetCents: body.budgetCents, status: "aberta" };
      db.jobs.push(job); save();
      return reply(201, { job: jobView(job) });
    }
    let m;
    if ((m = path.match(/^jobs\/([^/]+)\/apply$/)) && method === "POST") {
      if (me.role !== "freelancer") return err(403, "Somente freelancers se candidatam.");
      const job = db.jobs.find((j) => j.id === m[1]);
      if (!job || job.status !== "aberta") return err(404, "Vaga não disponível.");
      if (db.applications.some((a) => a.jobId === job.id && a.freelancerId === me.id)) return err(409, "Você já se candidatou a esta vaga.");
      const app = { id: uid("app"), jobId: job.id, companyId: job.companyId, freelancerId: me.id, message: body.message || "", status: "pendente" };
      db.applications.push(app); save();
      return reply(201, { application: app });
    }
    if (path === "applications") return reply(200, { applications: db.applications
      .filter((a) => me.role === "empresa" ? a.companyId === me.id : a.freelancerId === me.id)
      .map((a) => ({ ...a, jobTitle: db.jobs.find((j) => j.id === a.jobId)?.title, freelancerName: userById(a.freelancerId)?.name, companyName: userById(a.companyId)?.name })) });
    if ((m = path.match(/^applications\/([^/]+)\/accept$/)) && method === "POST") {
      const app = db.applications.find((a) => a.id === m[1]);
      if (!app || app.companyId !== me.id) return err(404, "Candidatura não encontrada.");
      if (app.status !== "pendente") return err(409, "Candidatura já processada.");
      const job = db.jobs.find((j) => j.id === app.jobId);
      if (!job) return err(404, "Vaga não encontrada.");
      if (job.status !== "aberta") return err(409, "Esta vaga já foi preenchida. Não é possível aceitar outra candidatura.");
      app.status = "aceita"; job.status = "preenchida";
      // As demais candidaturas pendentes da mesma vaga são recusadas automaticamente.
      db.applications.forEach((a) => { if (a.jobId === job.id && a.id !== app.id && a.status === "pendente") a.status = "recusada"; });
      const contract = { id: uid("ctr"), jobId: job.id, companyId: me.id, freelancerId: app.freelancerId, status: "aguardando_checkin", checkinAt: null };
      db.contracts.push(contract);
      db.payments.push({ id: uid("pay"), contractId: contract.id, companyId: me.id, freelancerId: app.freelancerId, amountCents: job.budgetCents, status: "retido_escrow_simulado", releasedAt: null });
      save();
      return reply(201, { contract: contractView(contract) });
    }
    if (path === "contracts") return reply(200, { contracts: db.contracts.filter((c) => c.companyId === me.id || c.freelancerId === me.id).map(contractView) });
    if ((m = path.match(/^contracts\/([^/]+)\/checkin-token$/)) && method === "POST") {
      const contract = db.contracts.find((c) => c.id === m[1]);
      if (!contract || contract.companyId !== me.id) return err(404, "Contrato não encontrado.");
      if (contract.status !== "aguardando_checkin") return err(409, "Check-in não está pendente.");
      const nonce = uid("nonce") + uid("");
      db.nonces[nonce] = { contractId: contract.id, freelancerId: contract.freelancerId, usedAt: null, exp: Date.now() + 5 * 60 * 1000 };
      save();
      const token = "MF-" + btoa(JSON.stringify({ nonce, contractId: contract.id }));
      return reply(200, { token, expiresInSeconds: 300,
        qrSvg: `<div style="border:2px dashed #2563eb;border-radius:14px;padding:18px;margin:10px auto;max-width:280px"><strong>QR code de check-in</strong><br/><span style="color:#667085;font-size:13px">Nesta demo em arquivo único, copie o código abaixo e cole na área do freelancer. No projeto completo, aqui aparece o QR gráfico para escanear com a câmera.</span></div>` });
    }
    if (path === "checkin" && method === "POST") {
      if (me.role !== "freelancer") return err(403, "Somente o freelancer contratado faz check-in.");
      let payload; try { payload = JSON.parse(atob(String(body.token || "").trim().replace(/^MF-/i, ""))); } catch (e) { return err(400, "Código inválido ou expirado. Peça um novo à empresa."); }
      const rec = db.nonces[payload.nonce];
      if (!rec || rec.exp < Date.now()) return err(400, "Código inválido ou expirado. Peça um novo à empresa.");
      if (rec.freelancerId !== me.id) return err(403, "Este código foi emitido para outro freelancer.");
      if (rec.usedAt) return err(409, "Este código já foi utilizado.");
      const contract = db.contracts.find((c) => c.id === rec.contractId);
      if (!contract || contract.status !== "aguardando_checkin") return err(409, "Contrato não está aguardando check-in.");
      rec.usedAt = new Date().toISOString();
      contract.status = "em_execucao"; contract.checkinAt = rec.usedAt; save();
      return reply(200, { contract: contractView(contract), message: "Check-in confirmado. Serviço iniciado." });
    }
    if ((m = path.match(/^contracts\/([^/]+)\/complete$/)) && method === "POST") {
      const contract = db.contracts.find((c) => c.id === m[1]);
      if (!contract || contract.companyId !== me.id) return err(404, "Contrato não encontrado.");
      if (contract.status !== "em_execucao") return err(409, "Serviço precisa estar em execução (check-in feito).");
      contract.status = "concluido";
      const payment = db.payments.find((p) => p.contractId === contract.id);
      if (payment) { payment.status = "liberado_simulado"; payment.releasedAt = new Date().toISOString(); }
      save();
      return reply(200, { contract: contractView(contract) });
    }
    if (path === "payments") return reply(200, { payments: db.payments
      .filter((p) => p.companyId === me.id || p.freelancerId === me.id)
      .map((p) => ({ ...p, jobTitle: db.jobs.find((j) => j.id === db.contracts.find((c) => c.id === p.contractId)?.jobId)?.title, freelancerName: userById(p.freelancerId)?.name, companyName: userById(p.companyId)?.name })) });

    if (path === "finance") {
      const payments = db.payments
        .filter((p) => p.companyId === me.id || p.freelancerId === me.id)
        .map((p) => ({ ...p, jobTitle: db.jobs.find((j) => j.id === db.contracts.find((c) => c.id === p.contractId)?.jobId)?.title, freelancerName: userById(p.freelancerId)?.name, companyName: userById(p.companyId)?.name }));
      const sum = (list) => list.reduce((x, p) => x + p.amountCents, 0);
      const held = payments.filter((p) => p.status.startsWith("retido"));
      const released = payments.filter((p) => p.status.startsWith("liberado"));
      // Escrow SIMULADO, igual ao backend: nenhum dinheiro real é movimentado.
      return reply(200, { simulated: true, totals: {
        heldCents: sum(held), heldCount: held.length,
        releasedCents: sum(released), releasedCount: released.length,
        movedCents: sum(payments), count: payments.length,
      }, payments });
    }
    if (path === "profile") {
      const mine = (c) => c.companyId === me.id || c.freelancerId === me.id;
      const received = db.reviews.filter((r) => r.toId === me.id);
      return reply(200, { user: pub(me), stats: {
        jobs: me.role === "empresa" ? db.jobs.filter((j) => j.companyId === me.id).length : db.jobs.filter((j) => j.status === "aberta").length,
        applications: db.applications.filter((a) => me.role === "empresa" ? a.companyId === me.id : a.freelancerId === me.id).length,
        contractsActive: db.contracts.filter((c) => mine(c) && c.status !== "concluido").length,
        contractsDone: db.contracts.filter((c) => mine(c) && c.status === "concluido").length,
        heldCents: db.payments.filter((p) => mine(p) && p.status.startsWith("retido")).reduce((x, p) => x + p.amountCents, 0),
        releasedCents: db.payments.filter((p) => mine(p) && p.status.startsWith("liberado")).reduce((x, p) => x + p.amountCents, 0),
        ratingCount: received.length,
        ratingAvg: received.length ? Math.round((received.reduce((x, r) => x + r.rating, 0) / received.length) * 10) / 10 : null,
      } });
    }
    if (path === "reviews" && method === "GET") {
      const view = (r) => ({ ...r, fromName: userById(r.fromId)?.name, toName: userById(r.toId)?.name,
        jobTitle: db.jobs.find((j) => j.id === db.contracts.find((c) => c.id === r.contractId)?.jobId)?.title });
      const pending = db.contracts
        .filter((c) => (c.companyId === me.id || c.freelancerId === me.id) && c.status === "concluido"
          && !db.reviews.some((r) => r.contractId === c.id && r.fromId === me.id))
        .map((c) => ({ contractId: c.id, jobTitle: db.jobs.find((j) => j.id === c.jobId)?.title,
          counterpartName: userById(c.companyId === me.id ? c.freelancerId : c.companyId)?.name }));
      return reply(200, { received: db.reviews.filter((r) => r.toId === me.id).map(view),
        given: db.reviews.filter((r) => r.fromId === me.id).map(view), pending });
    }
    if (path === "reviews" && method === "POST") {
      const contract = db.contracts.find((c) => c.id === body.contractId);
      if (!contract || (contract.companyId !== me.id && contract.freelancerId !== me.id))
        return err(404, "Contrato não encontrado.");
      if (contract.status !== "concluido") return err(409, "Só é possível avaliar após a conclusão do serviço.");
      if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5)
        return err(400, "Escolha uma nota de 1 a 5 estrelas.");
      if (db.reviews.some((r) => r.contractId === contract.id && r.fromId === me.id))
        return err(409, "Você já avaliou este contrato.");
      const review = { id: uid("rev"), contractId: contract.id, fromId: me.id,
        toId: contract.companyId === me.id ? contract.freelancerId : contract.companyId,
        rating: body.rating, comment: String(body.comment || "").trim().slice(0, 500),
        createdAt: new Date().toISOString() };
      db.reviews.push(review); save();
      return reply(201, { review });
    }
    if (path === "notifications" && method === "GET") {
      // Derivadas do estado atual da demo (sem inventar eventos).
      const list = [];
      const jobTitle = (id) => db.jobs.find((j) => j.id === id)?.title || "Serviço";
      if (me.role === "empresa") db.applications.filter((a) => a.companyId === me.id && a.status === "pendente")
        .forEach((a) => list.push({ id: "n_" + a.id, icon: "📥", tab: "candidaturas",
          title: "Nova candidatura", detail: `${userById(a.freelancerId)?.name || "Freelancer"} se candidatou a “${jobTitle(a.jobId)}”.` }));
      if (me.role === "freelancer") db.applications.filter((a) => a.freelancerId === me.id && a.status === "aceita")
        .forEach((a) => list.push({ id: "n_" + a.id, icon: "🎉", tab: "contratos",
          title: "Candidatura aceita", detail: `Você foi contratado(a) para “${jobTitle(a.jobId)}”. Aguarde o código de check-in da empresa.` }));
      if (me.role === "freelancer") db.applications.filter((a) => a.freelancerId === me.id && a.status === "recusada")
        .forEach((a) => list.push({ id: "n_" + a.id, icon: "📭", tab: "candidaturas",
          title: "Candidatura não selecionada", detail: `A vaga “${jobTitle(a.jobId)}” foi preenchida por outro freelancer. Continue explorando novas vagas.` }));
      db.contracts.filter((c) => c.companyId === me.id || c.freelancerId === me.id).forEach((c) => {
        if (c.status === "aguardando_checkin") list.push({ id: "n_ctr_" + c.id, icon: "📷", tab: "contratos",
          title: me.role === "empresa" ? "Gere o código de check-in" : "Check-in pendente",
          detail: me.role === "empresa" ? `Mostre o código MF- ao freelancer na chegada para “${jobTitle(c.jobId)}”.`
            : `Na chegada, peça o código MF- à empresa para iniciar “${jobTitle(c.jobId)}”.` });
        if (c.status === "em_execucao" && me.role === "empresa") list.push({ id: "n_exec_" + c.id, icon: "🛠️", tab: "contratos",
          title: "Serviço em execução", detail: `“${jobTitle(c.jobId)}” começou. Ao terminar, conclua para liberar o pagamento (simulado).` });
        if (c.status === "concluido" && !db.reviews.some((r) => r.contractId === c.id && r.fromId === me.id))
          list.push({ id: "n_rev_" + c.id, icon: "⭐", tab: "avaliacoes",
            title: "Avalie o serviço concluído", detail: `Conte como foi “${jobTitle(c.jobId)}” para fortalecer a reputação na plataforma.` });
      });
      db.payments.filter((p) => (p.companyId === me.id || p.freelancerId === me.id) && p.status.startsWith("liberado"))
        .forEach((p) => list.push({ id: "n_pay_" + p.id, icon: "💸", tab: "pagamentos",
          title: "Pagamento liberado (simulado)", detail: `Valor de “${jobTitle(db.contracts.find((c) => c.id === p.contractId)?.jobId)}” liberado do escrow simulado.` }));
      const unread = db.messages.filter((m) => m.toId === me.id && !m.readAt);
      if (unread.length) list.push({ id: "n_msg_" + unread[unread.length - 1].id, icon: "💬", tab: "mensagens",
        title: "Mensagens não lidas", detail: `Você tem ${unread.length} mensagem(ns) não lida(s).` });
      const readIds = new Set(db.readNotifications[me.id] || []);
      return reply(200, { notifications: list.filter((n) => !readIds.has(n.id)) });
    }
    if (path === "notifications/read" && method === "POST") {
      const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
      const current = new Set(db.readNotifications[me.id] || []);
      ids.forEach((id) => current.add(String(id)));
      db.readNotifications[me.id] = [...current];
      save();
      return reply(200, { ok: true, read: db.readNotifications[me.id].length });
    }
    if (path === "messages/read" && method === "POST") {
      const now = new Date().toISOString();
      db.messages.forEach((m) => { if (m.toId === me.id && !m.readAt) m.readAt = now; });
      save();
      return reply(200, { ok: true, unread: db.messages.filter((m) => m.toId === me.id && !m.readAt).length });
    }
    if (path === "messages" && method === "GET") return reply(200, { messages: db.messages
      .filter((x) => x.fromId === me.id || x.toId === me.id)
      .map((x) => ({ ...x, fromName: userById(x.fromId)?.name, toName: userById(x.toId)?.name })) });
    if (path === "messages" && method === "POST") {
      const to = userById(body.toUserId);
      if (!to || to.id === me.id || to.role === me.role) return err(400, "Destinatário inválido.");
      const text = String(body.body || "").trim();
      if (!text) return err(400, "Mensagem vazia.");
      const msg = { id: uid("msg"), fromId: me.id, toId: to.id, body: text, createdAt: new Date().toISOString(), readAt: null };
      db.messages.push(msg); save();
      return reply(201, { message: msg });
    }
    return err(404, "Rota não encontrada.");
  };
})();
