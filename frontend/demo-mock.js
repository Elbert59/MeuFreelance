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
  // IDs/sessões/nonces com aleatoriedade criptográfica (nunca Math.random).
  const randHex = (bytes) => {
    const buf = new Uint8Array(bytes);
    (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(buf)
      : buf.forEach((_, i) => { buf[i] = Math.floor(Math.random() * 256); });
    return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const uid = (p) => p + "_" + randHex(12);
  // Senha na demo: nunca em texto puro no localStorage. Hash SHA-256 com salt
  // por usuário (a demo é local e sem servidor; produção usa scrypt no backend
  // — ver docs/SECURITY.md). Contas demo usam salt/hash fixos conhecidos.
  const DEMO_SALT = "meu-free-demo-v1";
  const DEMO_HASH = "6e9b5747f2295c699cb86b4180e68b4173fe231ed04f588f1d6f0b514f4b00bf"; // Demo@12345
  async function hashDemoPassword(salt, password) {
    const data = new TextEncoder().encode(salt + ":" + password);
    if (window.crypto?.subtle) {
      const digest = await window.crypto.subtle.digest("SHA-256", data);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    // Sem WebCrypto (contexto não seguro): hash iterado simples, só para não
    // guardar texto puro nesta simulação local. NÃO é proteção real.
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const text = salt + ":" + password;
    for (let round = 0; round < 5000; round++)
      for (let i = 0; i < text.length; i++) {
        h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193) >>> 0;
        h2 = Math.imul(h2 + text.charCodeAt(i) + round, 0x85ebca6b) >>> 0;
      }
    return "fnv" + h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }
  const digits = (v) => String(v || "").replace(/\D/g, "");
  function validCPF(v){const c=digits(v);if(c.length!==11||/^(\d)\1{10}$/.test(c))return false;
    const chk=(l)=>{let s=0;for(let i=0;i<l;i++)s+=+c[i]*(l+1-i);const r=(s*10)%11;return (r===10?0:r)===+c[l]};return chk(9)&&chk(10)}
  function validCNPJ(v){const c=digits(v);if(c.length!==14||/^(\d)\1{13}$/.test(c))return false;
    const chk=(l)=>{let s=0,w=l-7;for(let i=0;i<l;i++){s+=+c[i]*w--;if(w<2)w=9}const r=s%11;return (r<2?0:11-r)===+c[l]};return chk(12)&&chk(13)}

  function seed() {
    const empresa = { id: "usr_empresa_demo", role: "empresa", name: "Empresa Demo Ltda", email: "empresa@demo.com", passwordSalt: DEMO_SALT, passwordHash: DEMO_HASH, document: "11222333000181", documentType: "CNPJ", verified: true, photoDataUrl: null };
    const freelancer = { id: "usr_freelancer_demo", role: "freelancer", name: "Freelancer Demo", email: "freelancer@demo.com", passwordSalt: DEMO_SALT, passwordHash: DEMO_HASH, document: "52998224725", documentType: "CPF", verified: true, photoDataUrl: null };
    // Variedade para busca/filtros testáveis (espelha o seed do backend).
    const seedJobs = [
      { title: "Instalação de rede e cabeamento", category: "Tecnologia", location: "São Paulo/SP — presencial", budgetCents: 85000, daysAgo: 0, description: "Instalar e testar 12 pontos de rede. Check-in por QR code na chegada." },
      { title: "Design de landing page", category: "Design", location: "Remoto", budgetCents: 120000, daysAgo: 1, description: "Landing page responsiva com identidade visual existente." },
      { title: "Manutenção elétrica preventiva", category: "Manutenção", location: "Campinas/SP — presencial", budgetCents: 60000, daysAgo: 2, description: "Inspeção de quadro elétrico e relatório fotográfico." },
      { title: "Limpeza pós-obra de escritório", category: "Limpeza", location: "São Paulo/SP — presencial", budgetCents: 35000, daysAgo: 3, description: "Limpeza completa de escritório de 200 m² após reforma." },
      { title: "Fotografia de evento corporativo", category: "Eventos", location: "Curitiba/PR — presencial", budgetCents: 95000, daysAgo: 4, description: "Cobertura fotográfica de evento com entrega editada em 48h." },
      { title: "Suporte técnico remoto nível 1", category: "Tecnologia", location: "Remoto", budgetCents: 45000, daysAgo: 5, description: "Atendimento a chamados e triagem de incidentes durante o dia." },
      { title: "Entregas urbanas com moto própria", category: "Logística", location: "Belo Horizonte/MG — presencial", budgetCents: 28000, daysAgo: 6, description: "Rota de entregas no centro, combustível por conta da empresa." },
      { title: "Pintura de fachada comercial", category: "Manutenção", location: "Campinas/SP — presencial", budgetCents: 150000, daysAgo: 7, description: "Pintura externa com andaime e material fornecidos." },
    ].map(({ daysAgo, ...j }) => {
      const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
      const feeCents = Math.round(j.budgetCents * 0.10);
      return { id: uid("job"), companyId: empresa.id, ...j, dailyCents: j.budgetCents, feeCents,
        totalCents: j.budgetCents + feeCents, creditAppliedCents: 0, chargedCents: j.budgetCents + feeCents,
        simulatedPixCode: null, status: "aberta", createdAt: at,
        paidAt: at, publishedAt: at, cancelledAt: null };
    });
    return {
      seedVersion: 2,
      users: [empresa, freelancer],
      jobs: seedJobs,
      applications: [], contracts: [],
      payments: seedJobs.map((j) => ({ id: uid("pay"), jobId: j.id, contractId: null, companyId: empresa.id,
        freelancerId: null, amountCents: j.dailyCents, dailyCents: j.dailyCents, feeCents: j.feeCents,
        totalCents: j.totalCents, creditAppliedCents: 0, chargedCents: j.totalCents, simulatedPixCode: null,
        status: "retido_escrow_simulado", feeStatus: "retida", refundedCents: 0, creditGeneratedCents: 0,
        releasedCents: 0, feeCapturedCents: 0, createdAt: j.createdAt, paidAt: j.paidAt, releasedAt: null, refundedAt: null,
        creditGeneratedAt: null, autoReleased: false })),
      messages: [], reviews: [], credits: [], withdrawals: [], contractAcceptances: [], nonces: {}, readNotifications: {}, sessions: {},
    };
  }
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
  // Validação mínima de formato: JSON válido mas com formato errado (ex.: lista ou
  // texto) não pode travar a demo — nesse caso recomeça do seed de demonstração.
  if (!db || typeof db !== "object" || Array.isArray(db)) db = seed();
  // Migração defensiva: bancos salvos por versões anteriores não têm as coleções novas.
  ["users", "jobs", "applications", "contracts", "payments", "messages", "reviews", "credits", "withdrawals", "contractAcceptances"]
    .forEach((k) => { if (!Array.isArray(db[k])) db[k] = []; });
  // Migração taxa de 10%: vagas/pagamentos/contratos antigos ganham os campos
  // novos com padrão sensato, sem apagar dados (diária = valor antigo).
  db.jobs.forEach((j) => { if (j && j.feeCents === undefined) {
    j.dailyCents = j.budgetCents; j.feeCents = Math.round(j.budgetCents * 0.10);
    j.totalCents = j.dailyCents + j.feeCents; j.creditAppliedCents = 0; j.chargedCents = j.totalCents;
    j.cancelledAt = j.cancelledAt || null; } });
  db.payments.forEach((pay) => { if (pay && pay.feeCents === undefined) {
    pay.dailyCents = pay.amountCents; pay.feeCents = Math.round(pay.amountCents * 0.10);
    pay.totalCents = pay.dailyCents + pay.feeCents; pay.creditAppliedCents = 0; pay.chargedCents = pay.totalCents;
    pay.jobId = pay.jobId || db.contracts.find((c) => c.id === pay.contractId)?.jobId || null;
    pay.feeStatus = pay.status.startsWith("liberado") ? "capturada" : "retida";
    pay.refundedCents = 0; pay.creditGeneratedCents = 0;
    pay.releasedCents = pay.status.startsWith("liberado") ? pay.dailyCents : 0;
    pay.feeCapturedCents = pay.status.startsWith("liberado") ? pay.feeCents : 0;
    pay.refundedAt = null; pay.creditGeneratedAt = null; pay.autoReleased = false; } });
  // Migração pagamento simulado: vagas antigas já abertas continuam abertas
  // (pagamento considerado confirmado na época); campos novos ganham padrão.
  db.jobs.forEach((j) => { if (j) {
    if (j.simulatedPixCode === undefined) j.simulatedPixCode = null;
    if (j.paidAt === undefined) j.paidAt = j.status === "aguardando_pagamento" ? null : (j.createdAt || null);
    if (j.publishedAt === undefined) j.publishedAt = j.status === "aguardando_pagamento" ? null : (j.createdAt || null);
  } });
  db.payments.forEach((pay) => { if (pay) {
    if (pay.simulatedPixCode === undefined) pay.simulatedPixCode = null;
    if (pay.paidAt === undefined) pay.paidAt = pay.status === "aguardando_pagamento_simulado" ? null : (pay.createdAt || null);
  } });
  db.contracts.forEach((c) => { if (c) { c.checkoutAt = c.checkoutAt || null;
    c.confirmDeadlineAt = c.confirmDeadlineAt || null; c.cancelledBy = c.cancelledBy || null;
    c.dispute = c.dispute || null; c.autoReleased = !!c.autoReleased; } });
  if (!db.users.length) { const fresh = seed(); db.users = fresh.users; if (!db.jobs.length) db.jobs = fresh.jobs; }
  if (!db.nonces || typeof db.nonces !== "object" || Array.isArray(db.nonces)) db.nonces = {};
  if (!db.sessions || typeof db.sessions !== "object" || Array.isArray(db.sessions)) db.sessions = {};
  if (!db.readNotifications || typeof db.readNotifications !== "object" || Array.isArray(db.readNotifications)) db.readNotifications = {};
  // Migração seed v2 (busca/filtros): bancos antigos ganham as vagas demo novas
  // que faltam (por título), uma única vez, sem apagar nem duplicar nada.
  if ((db.seedVersion || 1) < 2) {
    const fresh = seed();
    const titles = new Set(db.jobs.map((j) => j && j.title));
    if (db.users.some((u) => u.id === "usr_empresa_demo")) {
      for (const job of fresh.jobs) {
        if (titles.has(job.title)) continue;
        db.jobs.push(job);
        const pay = fresh.payments.find((p) => p.jobId === job.id);
        if (pay) db.payments.push(pay);
      }
    }
    db.seedVersion = 2;
  }
  // Migração recusa com motivo: candidaturas antigas ganham os campos novos;
  // recusadas sem motivo recebem texto padrão, sem apagar nada.
  db.applications.forEach((a) => { if (a) {
    if (a.closedReason === undefined) a.closedReason = a.status === "recusada" ? "vaga_preenchida" : null;
    if (a.rejectReason === undefined)
      a.rejectReason = a.status === "recusada" ? "Vaga preenchida por outro profissional" : null;
    if (a.rejectMessage === undefined) a.rejectMessage = null;
    if (a.rejectedAt === undefined) a.rejectedAt = null;
  } });
  // Mensagens antigas (sem flag de leitura) contam como lidas, para não gerar aviso eterno.
  // Migração foto/reputação: usuários antigos ganham os campos novos sem
  // apagar nada. Só as contas demo nascem verificadas (como no backend);
  // cadastro novo continua não verificado até um KYC real existir.
  db.users.forEach((u) => { if (u) {
    if (u.photoDataUrl === undefined) u.photoDataUrl = null;
    if (u.verified === undefined)
      u.verified = u.id === "usr_empresa_demo" || u.id === "usr_freelancer_demo";
  } });
  db.messages.forEach((m) => { if (m && m.readAt === undefined) m.readAt = m.createdAt || new Date().toISOString(); });
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
  save();
  // Migração de segurança: bancos antigos guardavam a senha em texto puro.
  // Na primeira chamada, troca por salt+hash e apaga o campo antigo.
  let migrationPromise = null;
  function ensureMigrated() {
    if (!migrationPromise) migrationPromise = (async () => {
      let changed = false;
      for (const u of db.users) {
        if (u && typeof u.password === "string") {
          u.passwordSalt = randHex(12);
          u.passwordHash = await hashDemoPassword(u.passwordSalt, u.password);
          delete u.password;
          changed = true;
        }
      }
      if (changed) save();
    })();
    return migrationPromise;
  }
  const newSession = (user) => {
    const token = randHex(32);
    db.sessions[token] = { userId: user.id, exp: Date.now() + 2 * 60 * 60 * 1000 };
    save();
    return token;
  };

  const pub = (u) => u && ({ id: u.id, role: u.role, name: u.name, email: u.email, documentType: u.documentType,
    documentMasked: "***" + u.document.slice(-4), verified: u.verified === true, photoDataUrl: u.photoDataUrl || null });
  const userById = (id) => db.users.find((u) => u.id === id);
  // Reputação pública compacta (espelha o backend, sem documento/e-mail).
  const ratingSummary = (userId) => {
    const received = db.reviews.filter((r) => r.toId === userId);
    return { ratingCount: received.length,
      ratingAvg: received.length ? Math.round((received.reduce((x, r) => x + r.rating, 0) / received.length) * 10) / 10 : null };
  };
  const partyView = (prefix, userId) => {
    const u = userById(userId); const rating = ratingSummary(userId);
    return { [prefix + "Name"]: u?.name || null, [prefix + "Verified"]: u?.verified === true,
      [prefix + "PhotoUrl"]: u?.photoDataUrl || null,
      [prefix + "RatingAvg"]: rating.ratingAvg, [prefix + "RatingCount"]: rating.ratingCount };
  };
  const jobView = (j) => { const { simulatedPixCode, creditAppliedCents, chargedCents, ...safe } = j;
    return { ...safe, companyName: userById(j.companyId)?.name || "Empresa", ...partyView("company", j.companyId) }; };
  const ownJobView = (j) => ({ ...j, companyName: userById(j.companyId)?.name || "Empresa", ...partyView("company", j.companyId), serviceContract: serviceContractSummary(j.id) });

  // Contrato de prestação de serviço — espelha o backend: aceite explícito
  // dos dois lados, versão, data/hora, snapshot e hash do conteúdo.
  // v2 ajustou só a apresentação; aceites v1 seguem consultáveis como v1.
  const SERVICE_CONTRACT_VERSION = "v2";
  const SERVICE_CONTRACT_CLAUSES_V1 = [
  "Serviço eventual e autônomo, sem vínculo empregatício e sem exclusividade entre empresa e freelancer.",
  "O freelancer pode recusar vagas e atender outras empresas; a empresa pode contratar outros profissionais.",
  "A diária é do freelancer por inteiro. A taxa de 10% é só da empresa, por cima da diária.",
  "Nesta demonstração, o valor fica retido de forma simulada e é liberado após a confirmação da empresa ou em 48h sem resposta.",
  "A chegada é registrada por QR ou código de check-in de uso único.",
  "Cancelamento, falta, estorno e crédito seguem as regras mostradas na plataforma para cada situação.",
  "Cada parte responde pelos seus atos. A empresa mantém o local seguro e fornece EPI quando o serviço exigir.",
  "Nota ou recibo do serviço e da taxa serão emitidos conforme o caso e a legislação aplicável.",
  "Não combinar pagamento por fora da plataforma para este serviço.",
  "Dados pessoais são usados só para operar o serviço, conforme a LGPD. Em disputa, a plataforma faz a mediação inicial.",
  ];
  const SERVICE_CONTRACT_CLAUSES_BY_VERSION = {
    v1: SERVICE_CONTRACT_CLAUSES_V1,
    v2: SERVICE_CONTRACT_CLAUSES_V1,
  };
  const SERVICE_CONTRACT_CLAUSES =
    SERVICE_CONTRACT_CLAUSES_BY_VERSION[SERVICE_CONTRACT_VERSION];
  const serviceContractSnapshot = (job) => ({
    jobId: job.id, title: job.title, category: job.category, location: job.location,
    description: job.description, companyId: job.companyId,
    companyName: userById(job.companyId)?.name || "Empresa",
    dailyCents: job.dailyCents ?? job.budgetCents, feeCents: job.feeCents, totalCents: job.totalCents,
  });
  // Hash determinístico do conteúdo aceito (demo local, sem servidor).
  const serviceContractHash = (snapshot) => {
    const text = JSON.stringify({ version: SERVICE_CONTRACT_VERSION, clauses: SERVICE_CONTRACT_CLAUSES, snapshot });
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  };
  const acceptanceOf = (jobId, userId) =>
    db.contractAcceptances.find((a) => a.jobId === jobId && a.userId === userId) || null;
  function recordServiceContractAcceptance(job, user) {
    const existing = acceptanceOf(job.id, user.id);
    if (existing) return existing;
    const snapshot = serviceContractSnapshot(job);
    const acceptance = { id: uid("sca"), jobId: job.id, userId: user.id, role: user.role, name: user.name,
      version: SERVICE_CONTRACT_VERSION, acceptedAt: new Date().toISOString(),
      contentHash: serviceContractHash(snapshot), snapshot };
    db.contractAcceptances.push(acceptance);
    return acceptance;
  }
  const validServiceContractAcceptance = (body) =>
    body?.serviceContractAccepted === true && body?.serviceContractVersion === SERVICE_CONTRACT_VERSION;
  const serviceContractSummary = (jobId, freelancerId = null) => {
    const company = db.contractAcceptances.find((a) => a.jobId === jobId && a.role === "empresa");
    const freelancer = freelancerId ? acceptanceOf(jobId, freelancerId) : null;
    return { version: freelancer?.version || company?.version || SERVICE_CONTRACT_VERSION,
      companyVersion: company?.version || null,
      freelancerVersion: freelancer?.version || null,
      companyAcceptedAt: company?.acceptedAt || null,
      freelancerAcceptedAt: freelancer?.acceptedAt || null };
  };
  function serviceContractView(job, viewer) {
    const isCompany = viewer.id === job.companyId;
    const acceptances = db.contractAcceptances
      .filter((a) => a.jobId === job.id && (isCompany || a.role === "empresa" || a.userId === viewer.id))
      .map((a) => ({ role: a.role, name: a.name, userId: a.userId, version: a.version,
        acceptedAt: a.acceptedAt, contentHash: a.contentHash }));
    const acceptedVersions = [...new Set(acceptances.map((a) => a.version))]
      .filter((v) => SERVICE_CONTRACT_CLAUSES_BY_VERSION[v]);
    const versions = (acceptedVersions.length ? acceptedVersions : [SERVICE_CONTRACT_VERSION])
      .map((version) => ({ version, clauses: SERVICE_CONTRACT_CLAUSES_BY_VERSION[version] }));
    return { version: versions[versions.length - 1].version,
      clauses: versions[versions.length - 1].clauses, versions,
      snapshot: serviceContractSnapshot(job), acceptances,
      companyAccepted: acceptances.some((a) => a.role === "empresa"),
      freelancerAccepted: acceptances.some((a) => a.role === "freelancer" && (isCompany || a.userId === viewer.id)),
      legacyNote: "Aceite não registrado (vaga anterior a esta versão)." };
  }
  const contractView = (c) => ({ ...c, jobTitle: db.jobs.find((j) => j.id === c.jobId)?.title,
    ...partyView("company", c.companyId), ...partyView("freelancer", c.freelancerId),
    payment: db.payments.find((p) => p.contractId === c.id) || null,
    serviceContract: serviceContractSummary(c.jobId, c.freelancerId) });
  // Foto de perfil: mesma validação do backend (mime, base64, tamanho e
  // assinatura). Na demo fica no localStorage deste navegador.
  function validatePhotoDataUrl(value) {
    if (value === null) return { ok: true, photoDataUrl: null };
    if (typeof value !== "string") return { ok: false, error: "Foto inválida." };
    const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) return { ok: false, error: "Use uma imagem JPG, PNG ou WebP." };
    const type = match[1], base64 = match[2];
    if (base64.length % 4 !== 0) return { ok: false, error: "Foto inválida." };
    let binary;
    try { binary = atob(base64); } catch (e) { return { ok: false, error: "Foto inválida." }; }
    if (!binary.length) return { ok: false, error: "Foto vazia." };
    if (binary.length > 200 * 1024) return { ok: false, error: "Foto muito grande. Envie uma imagem menor." };
    const byte = (i) => binary.charCodeAt(i);
    const signatureOk =
      (type === "jpeg" && byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff) ||
      (type === "png" && byte(0) === 0x89 && byte(1) === 0x50 && byte(2) === 0x4e && byte(3) === 0x47) ||
      (type === "webp" && binary.slice(0, 4) === "RIFF" && binary.slice(8, 12) === "WEBP");
    if (!signatureOk) return { ok: false, error: "O arquivo não é uma imagem JPG, PNG ou WebP válida." };
    return { ok: true, photoDataUrl: value };
  }
  const reply = (status, data) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(data) });
  const err = (status, error) => reply(status, { error });

  // Taxa de 10% paga só pela empresa; crédito, estorno e liberação em 48h
  // espelham o backend (paridade). Tudo simulado, sem dinheiro real.
  const feeFor = (dailyCents) => Math.round(dailyCents * 0.10);
  // Busca/filtros de vagas — mesma semântica do backend: normalização sem
  // acentos/caixa, parâmetro inválido = 400, só vagas abertas no público.
  const normalizeText = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim().replace(/\s+/g, " ");
  function parseJobFilters(params) {
    const sort = params.get("sort") || "recent";
    if (!["recent", "daily_desc", "daily_asc"].includes(sort))
      return { error: "Ordenação inválida. Use recent, daily_desc ou daily_asc." };
    const cents = (name) => {
      const raw = params.get(name);
      if (raw === null || raw === "") return null;
      return /^\d+$/.test(raw) ? Number(raw) : undefined;
    };
    const minDailyCents = cents("minDailyCents"), maxDailyCents = cents("maxDailyCents");
    if (minDailyCents === undefined || maxDailyCents === undefined)
      return { error: "Faixa de diária inválida: use centavos inteiros, sem sinal." };
    if (minDailyCents !== null && maxDailyCents !== null && minDailyCents > maxDailyCents)
      return { error: "Diária mínima maior que a máxima." };
    const q = normalizeText(params.get("q")), category = normalizeText(params.get("category")),
      location = normalizeText(params.get("location"));
    if (q.length > 200 || category.length > 80 || location.length > 120)
      return { error: "Busca ou filtro muito longo." };
    return { q, category, location, minDailyCents, maxDailyCents, sort };
  }
  function filterJobs(jobs, f) {
    const daily = (j) => j.dailyCents ?? j.budgetCents;
    const when = (j) => Date.parse(j.publishedAt || j.createdAt || 0) || 0;
    const terms = f.q ? f.q.split(" ").slice(0, 10) : [];
    const found = jobs.filter((j) => {
      const haystack = normalizeText(`${j.title} ${j.description} ${j.category} ${j.location} ${userById(j.companyId)?.name || ""}`);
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
  const paymentOfJob = (jobId) => db.payments.find((x) => x.jobId === jobId) || null;
  const paymentOfContract = (id) => db.payments.find((x) => x.contractId === id) || null;
  const creditBalance = (companyId) => db.credits.filter((c) => c.companyId === companyId)
    .reduce((sum, c) => sum + c.remainingCents, 0);
  function grantCredit(companyId, amountCents, source) {
    if (amountCents <= 0) return;
    db.credits.push({ id: uid("crd"), companyId, amountCents, remainingCents: amountCents,
      source, createdAt: new Date().toISOString() });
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
  function refundFull(payment) {
    const now = new Date().toISOString();
    payment.status = "estornado_simulado"; payment.feeStatus = "estornada";
    payment.refundedCents = payment.chargedCents;
    payment.creditGeneratedCents = payment.creditAppliedCents;
    payment.refundedAt = now;
    if (payment.creditAppliedCents > 0) {
      grantCredit(payment.companyId, payment.creditAppliedCents, "credito_restaurado_cancelamento_vaga");
      payment.creditGeneratedAt = now;
    }
  }
  function refundDailyFeeToCredit(payment, source) {
    const now = new Date().toISOString();
    const creditOnDaily = Math.max(0, payment.creditAppliedCents - payment.feeCents);
    payment.status = "estornado_simulado"; payment.feeStatus = "convertida_em_credito";
    payment.refundedCents = payment.dailyCents - creditOnDaily;
    payment.creditGeneratedCents = payment.feeCents + creditOnDaily;
    payment.refundedAt = now; payment.creditGeneratedAt = now;
    grantCredit(payment.companyId, payment.creditGeneratedCents, source);
  }
  function releasePayment(contract, payment, auto) {
    const now = new Date().toISOString();
    contract.status = "concluido"; contract.completedAt = now; contract.autoReleased = !!auto;
    if (payment) {
      payment.status = "liberado_simulado"; payment.feeStatus = "capturada";
      payment.releasedCents = payment.dailyCents; payment.feeCapturedCents = payment.feeCents;
      payment.releasedAt = now; payment.autoReleased = !!auto;
    }
  }
  function processAutoRelease() {
    let changed = false;
    db.contracts.forEach((c) => {
      if (c.status === "aguardando_confirmacao" && c.confirmDeadlineAt
          && new Date(c.confirmDeadlineAt).getTime() <= Date.now()) {
        releasePayment(c, paymentOfContract(c.id), true); changed = true;
      }
    });
    if (changed) save();
  }

  // Carteira virtual (espelha o backend): disponível do freelancer = diárias
  // liberadas − saques; da empresa = estornos − saques. Crédito de taxa não é
  // sacável (abate a próxima vaga). Saque é SIMULADO, sem Pix real.
  function pixKeyType(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > 140) return null;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw)) return "email";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return "aleatoria";
    const d = digits(raw);
    if (d.length === 11 && validCPF(d)) return "cpf";
    if (d.length === 14 && validCNPJ(d)) return "cnpj";
    const phone = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
    if (/^[1-9][0-9]9[0-9]{8}$/.test(phone) || /^[1-9][0-9][2-5][0-9]{7}$/.test(phone)) return "telefone";
    return null;
  }
  const maskPixKey = (key) => {
    const raw = String(key || "").trim();
    if (raw.includes("@")) { const [a, b] = raw.split("@"); return a.slice(0, 2) + "***@" + b; }
    const d = digits(raw);
    if (d.length >= 8) return "***" + d.slice(-4);
    return raw.length > 8 ? raw.slice(0, 4) + "***" + raw.slice(-4) : "***";
  };
  function walletView(me) {
    const payments = db.payments.filter((p) => p.companyId === me.id || p.freelancerId === me.id);
    const withdrawals = db.withdrawals.filter((w) => w.userId === me.id);
    const sum = (list, f) => list.reduce((x, p) => x + (f(p) || 0), 0);
    const held = payments.filter((p) => p.status.startsWith("retido"));
    const disputeIds = new Set(db.contracts.filter((c) => c.status === "em_disputa").map((c) => c.id));
    const disputed = payments.filter((p) => disputeIds.has(p.contractId));
    const pendingPay = payments.filter((p) => p.status === "aguardando_pagamento_simulado");
    const withdrawnCents = sum(withdrawals, (w) => w.amountCents);
    const earnedCents = me.role === "freelancer"
      ? sum(payments.filter((p) => p.status.startsWith("liberado")), (p) => p.releasedCents ?? p.dailyCents)
      : sum(payments.filter((p) => p.status === "estornado_simulado"), (p) => p.refundedCents);
    const jobTitle = (p) => db.jobs.find((j) => j.id === (p.jobId || db.contracts.find((c) => c.id === p.contractId)?.jobId))?.title || "Serviço";
    const tx = [];
    const add = (at, type, label, amountCents, p) => { if (at && amountCents) tx.push({
      id: type + "_" + (p?.id || at), at, type, label, amountCents, jobTitle: p ? jobTitle(p) : null }); };
    payments.forEach((p) => {
      if (me.role === "empresa") {
        add(p.paidAt, "pagamento_vaga", "Pagamento da vaga (simulado)", -p.chargedCents, p);
        if (p.creditAppliedCents) add(p.paidAt, "credito_usado", "Crédito usado na vaga", p.creditAppliedCents, p);
        add(p.refundedAt, "estorno", "Estorno recebido (simulado)", p.refundedCents, p);
        add(p.creditGeneratedAt, "credito_gerado", "Crédito gerado (abate próxima vaga)", p.creditGeneratedCents, p);
        add(p.releasedAt, "taxa_capturada", "Taxa de 10% capturada", -p.feeCapturedCents, p);
      } else {
        add(p.releasedAt, "diaria_liberada", p.autoReleased ? "Diária liberada automática (48h)" : "Diária liberada", p.releasedCents, p);
      }
    });
    withdrawals.forEach((w) => tx.push({ id: w.id, at: w.createdAt, type: "saque",
      label: `Saque simulado · Pix ${w.pixKeyType} ${w.pixKeyMasked}`, amountCents: -w.amountCents, jobTitle: null }));
    tx.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { simulated: true, balances: {
      availableCents: Math.max(0, earnedCents - withdrawnCents),
      heldCents: me.role === "empresa" ? sum(held, (p) => p.totalCents ?? p.amountCents) : sum(held, (p) => p.dailyCents ?? p.amountCents),
      heldCount: held.length,
      pendingPaymentCents: me.role === "empresa" ? sum(pendingPay, (p) => p.chargedCents) : 0,
      pendingPaymentCount: me.role === "empresa" ? pendingPay.length : 0,
      creditBalanceCents: me.role === "empresa" ? creditBalance(me.id) : 0,
      creditReservedCents: me.role === "empresa" ? sum(pendingPay, (p) => p.creditAppliedCents) : 0,
      disputeCents: me.role === "empresa" ? sum(disputed, (p) => p.totalCents ?? p.amountCents) : sum(disputed, (p) => p.dailyCents ?? p.amountCents),
      withdrawnCents, earnedCents,
    }, transactions: tx, withdrawals: [...withdrawals].reverse() };
  }
  const ACTIVE = ["aguardando_checkin", "em_execucao", "aguardando_confirmacao", "em_disputa"];
  // Recusa de candidatura (espelha o backend): manual com motivo ou automática.
  const DEFAULT_REJECT_REASON = "A empresa optou por outro perfil desta vez.";
  function rejectApplication(app, closedReason, reason, message) {
    app.status = "recusada"; app.closedReason = closedReason;
    app.rejectReason = reason; app.rejectMessage = message || null;
    app.rejectedAt = new Date().toISOString();
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async function (url, options = {}) {
    const u = String(url);
    if (!u.includes("/api/")) return realFetch(url, options);
    await ensureMigrated();
    const path = u.split("/api/")[1].split("?")[0];
    const query = new URLSearchParams(u.split("?")[1] || "");
    const method = options.method || "GET";
    let body = {};
    try { body = options.body ? JSON.parse(options.body) : {}; } catch (e) { return err(400, "Dados inválidos."); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "Dados inválidos.");
    // Sessão aleatória com expiração (o token NÃO é o id do usuário).
    const auth = (options.headers?.Authorization || "").replace("Bearer ", "");
    const sessionRec = db.sessions[auth];
    const me = sessionRec && sessionRec.exp > Date.now() ? userById(sessionRec.userId) : null;

    const textField = (value, min, max) => typeof value === "string"
      && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
    if (path === "auth/register" && method === "POST") {
      const { role, name, email, password, document } = body;
      if (!["empresa", "freelancer"].includes(role)) return err(400, "Selecione empresa ou freelancer.");
      const cleanName = textField(name, 3, 120);
      if (!cleanName) return err(400, "Informe o nome completo ou razão social (até 120 caracteres).");
      if (typeof email !== "string" || email.trim().length > 254 || !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()))
        return err(400, "E-mail inválido.");
      if (!(typeof password === "string" && password.length >= 10 && password.length <= 128
          && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password)))
        return err(400, "Senha: 10 a 128 caracteres, com maiúscula, minúscula e número.");
      let type = null;
      if (role === "empresa") { if (!validCNPJ(document)) return err(400, "Empresa deve informar um CNPJ válido."); type = "CNPJ"; }
      else if (validCPF(document)) type = "CPF";
      else if (validCNPJ(document)) type = "CNPJ";
      else return err(400, "Freelancer deve informar um CPF ou CNPJ válido.");
      // Genérico: não revelar se foi e-mail ou documento que já existe.
      if (db.users.some((x) => x.email === email.trim().toLowerCase() || x.document === digits(document)))
        return err(409, "Não foi possível concluir o cadastro com estes dados. Confira e tente novamente ou faça login.");
      const salt = randHex(12);
      const user = { id: uid("usr"), role, name: cleanName, email: email.trim().toLowerCase(),
        passwordSalt: salt, passwordHash: await hashDemoPassword(salt, password),
        document: digits(document), documentType: type, verified: false, photoDataUrl: null };
      db.users.push(user); save();
      return reply(201, { token: newSession(user), user: pub(user) });
    }
    if (path === "auth/login" && method === "POST") {
      const user = db.users.find((x) => x.email === String(body.email || "").trim().toLowerCase());
      const candidate = typeof body.password === "string" && body.password.length <= 128 ? body.password : "";
      const hash = await hashDemoPassword(user?.passwordSalt || DEMO_SALT, candidate);
      if (!user || hash !== user.passwordHash) return err(401, "E-mail ou senha inválidos.");
      return reply(200, { token: newSession(user), user: pub(user) });
    }
    if (path === "jobs" && method === "GET") {
      if (query.get("mine") === "1") {
        if (!me) return err(401, "Faça login para continuar.");
        if (me.role !== "empresa") return err(403, "Somente empresas listam as próprias vagas.");
        processAutoRelease();
        const mine = db.jobs.filter((j) => j.companyId === me.id)
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return reply(200, { jobs: mine.map((j) => ({ ...ownJobView(j), payment: paymentOfJob(j.id) })), total: mine.length });
      }
      const filters = parseJobFilters(query);
      if (filters.error) return err(400, filters.error);
      const open = db.jobs.filter((j) => j.status === "aberta");
      const jobs = filterJobs(open, filters).map(jobView);
      return reply(200, { jobs, total: jobs.length, filters: jobFacets(open) });
    }
    if (!me) return err(401, "Faça login para continuar.");
    processAutoRelease();
    if (path === "me") return reply(200, { user: pub(me) });
    if (path === "auth/logout" && method === "POST") {
      // Revoga todas as sessões da conta neste navegador.
      for (const token of Object.keys(db.sessions))
        if (db.sessions[token].userId === me.id) delete db.sessions[token];
      save();
      return reply(200, { ok: true });
    }
    if (path === "dashboard") {
      const mine = (c) => c.companyId === me.id || c.freelancerId === me.id;
      return reply(200, { role: me.role,
        openJobs: db.jobs.filter((j) => j.status === "aberta" && (me.role === "freelancer" || j.companyId === me.id)).length,
        applications: db.applications.filter((a) => me.role === "empresa" ? a.companyId === me.id : a.freelancerId === me.id).length,
        activeContracts: db.contracts.filter((c) => mine(c) && ACTIVE.includes(c.status)).length,
        paymentsHeldCents: db.payments.filter((p) => mine(p) && p.status.startsWith("retido")).reduce((s, p) => s + (p.totalCents ?? p.amountCents), 0),
        creditBalanceCents: me.role === "empresa" ? creditBalance(me.id) : 0,
        pendingPayments: me.role === "empresa" ? db.jobs.filter((j) => j.companyId === me.id && j.status === "aguardando_pagamento").length : 0,
        messages: db.messages.filter((m) => m.toId === me.id && !m.readAt).length });
    }
    if (path === "jobs" && method === "POST") {
      if (me.role !== "empresa") return err(403, "Somente empresas publicam vagas.");
      const title = textField(body.title, 3, 120), category = textField(body.category, 2, 60),
        location = textField(body.location, 2, 120), description = textField(body.description, 3, 2000);
      if (!title || !category || !location || !description)
        return err(400, "Preencha título, categoria, local e descrição dentro dos limites (título até 120 e descrição até 2000 caracteres).");
      if (!Number.isSafeInteger(body.budgetCents) || body.budgetCents < 100 || body.budgetCents > 10_000_000)
        return err(400, "Informe uma diária entre R$ 1,00 e R$ 100.000,00.");
      if (!validServiceContractAcceptance(body))
        return err(400, "Leia e aceite o contrato de prestação de serviço para continuar.");
      const dailyCents = body.budgetCents;
      const feeCents = feeFor(dailyCents);
      const totalCents = dailyCents + feeCents;
      // Vaga nasce AGUARDANDO PAGAMENTO simulado (invisível para freelancers);
      // crédito reservado agora, consumido na confirmação, restaurado se
      // cancelar antes de pagar. Código Pix FICTÍCIO, nunca um payload real.
      const creditAppliedCents = consumeCredit(me.id, Math.min(creditBalance(me.id), totalCents));
      const simulatedPixCode = "SIMULADO-MEU-FREE-" + uid("").slice(1, 13).toUpperCase();
      const job = { id: uid("job"), companyId: me.id, title, category, location, description, budgetCents: body.budgetCents,
        dailyCents, feeCents, totalCents, creditAppliedCents, chargedCents: totalCents - creditAppliedCents,
        simulatedPixCode, status: "aguardando_pagamento", createdAt: new Date().toISOString(),
        paidAt: null, publishedAt: null, cancelledAt: null };
      db.jobs.push(job);
      const payment = { id: uid("pay"), jobId: job.id, contractId: null, companyId: me.id, freelancerId: null,
        amountCents: dailyCents, dailyCents, feeCents, totalCents, creditAppliedCents,
        chargedCents: job.chargedCents, simulatedPixCode,
        status: "aguardando_pagamento_simulado", feeStatus: "aguardando_pagamento",
        refundedCents: 0, creditGeneratedCents: 0, releasedCents: 0, feeCapturedCents: 0,
        createdAt: job.createdAt, paidAt: null, releasedAt: null, refundedAt: null, creditGeneratedAt: null, autoReleased: false };
      db.payments.push(payment);
      recordServiceContractAcceptance(job, me); save();
      return reply(201, { job: { ...ownJobView(job), payment } });
    }
    let m;
    if ((m = path.match(/^jobs\/([^/]+)\/pay-simulated$/)) && method === "POST") {
      if (me.role !== "empresa") return err(403, "Somente a empresa dona da vaga confirma o pagamento simulado.");
      const job = db.jobs.find((j) => j.id === m[1]);
      if (!job || job.companyId !== me.id) return err(404, "Vaga não encontrada.");
      if (job.status !== "aguardando_pagamento")
        return err(409, job.status === "cancelada" ? "Vaga cancelada: não é possível pagar." : "Pagamento simulado já confirmado para esta vaga.");
      // Confirma o pagamento SIMULADO: publica a vaga e retém o total em escrow.
      const now = new Date().toISOString();
      job.status = "aberta"; job.paidAt = now; job.publishedAt = now;
      const payment = paymentOfJob(job.id);
      if (payment) { payment.status = "retido_escrow_simulado"; payment.feeStatus = "retida"; payment.paidAt = now; }
      save();
      return reply(200, { job: { ...ownJobView(job), payment } });
    }
    if ((m = path.match(/^jobs\/([^/]+)\/cancel$/)) && method === "POST") {
      if (me.role !== "empresa") return err(403, "Somente a empresa cancela a vaga.");
      const job = db.jobs.find((j) => j.id === m[1]);
      if (!job || job.companyId !== me.id) return err(404, "Vaga não encontrada.");
      if (!["aguardando_pagamento", "aberta"].includes(job.status))
        return err(409, "Só é possível cancelar uma vaga aguardando pagamento ou aberta e não preenchida.");
      const awaitingPayment = job.status === "aguardando_pagamento";
      job.status = "cancelada"; job.cancelledAt = new Date().toISOString();
      db.applications.forEach((a) => { if (a.jobId === job.id && a.status === "pendente")
        rejectApplication(a, "vaga_cancelada", "Vaga cancelada pela empresa"); });
      const payment = paymentOfJob(job.id);
      if (awaitingPayment) {
        // Antes de pagar: nenhuma cobrança foi feita; crédito reservado volta.
        if (payment) {
          payment.status = "cancelado_sem_cobranca"; payment.feeStatus = "sem_cobranca";
          payment.refundedCents = 0; payment.creditGeneratedCents = payment.creditAppliedCents;
          if (payment.creditAppliedCents > 0) {
            grantCredit(payment.companyId, payment.creditAppliedCents, "credito_restaurado_cancelamento_sem_pagamento");
            payment.creditGeneratedAt = job.cancelledAt;
          }
        }
      } else if (payment) refundFull(payment);
      save();
      return reply(200, { job: { ...ownJobView(job), payment } });
    }
    if ((m = path.match(/^jobs\/([^/]+)\/apply$/)) && method === "POST") {
      if (me.role !== "freelancer") return err(403, "Somente freelancers se candidatam.");
      const job = db.jobs.find((j) => j.id === m[1]);
      if (!job) return err(404, "Vaga não disponível.");
      if (job.status === "aguardando_pagamento")
        return err(409, "Vaga aguardando o pagamento simulado da empresa: ainda não foi publicada.");
      if (job.status !== "aberta") return err(404, "Vaga não disponível.");
      const previous = db.applications.find((a) => a.jobId === job.id && a.freelancerId === me.id);
      if (previous?.status === "recusada" && previous.closedReason === "recusada_empresa")
        return err(409, "Sua candidatura a esta vaga foi recusada pela empresa e não é possível se candidatar novamente.");
      if (previous) return err(409, "Você já se candidatou a esta vaga.");
      if (!validServiceContractAcceptance(body))
        return err(400, "Leia e aceite o contrato de prestação de serviço para se candidatar.");
      const cleanMessage = body.message === undefined || body.message === "" ? "" : textField(body.message, 1, 1000);
      if (cleanMessage === null) return err(400, "Mensagem da candidatura inválida ou longa demais (máximo 1000 caracteres).");
      const app = { id: uid("app"), jobId: job.id, companyId: job.companyId, freelancerId: me.id, message: cleanMessage, status: "pendente", closedReason: null, rejectReason: null, rejectMessage: null, rejectedAt: null, createdAt: new Date().toISOString() };
      db.applications.push(app);
      recordServiceContractAcceptance(job, me); save();
      return reply(201, { application: app });
    }
    if (path === "applications") return reply(200, { applications: db.applications
      .filter((a) => me.role === "empresa" ? a.companyId === me.id : a.freelancerId === me.id)
      .map((a) => ({ ...a, jobTitle: db.jobs.find((j) => j.id === a.jobId)?.title,
        ...partyView("freelancer", a.freelancerId), ...partyView("company", a.companyId),
        serviceContract: serviceContractSummary(a.jobId, a.freelancerId) })) });
    if ((m = path.match(/^applications\/([^/]+)\/accept$/)) && method === "POST") {
      const app = db.applications.find((a) => a.id === m[1]);
      if (!app || app.companyId !== me.id) return err(404, "Candidatura não encontrada.");
      if (app.status !== "pendente") return err(409, "Candidatura já processada.");
      const job = db.jobs.find((j) => j.id === app.jobId);
      if (!job) return err(404, "Vaga não encontrada.");
      if (job.status !== "aberta") return err(409, "Esta vaga já foi preenchida. Não é possível aceitar outra candidatura.");
      app.status = "aceita"; job.status = "preenchida";
      // As demais candidaturas pendentes da mesma vaga são recusadas automaticamente.
      db.applications.forEach((a) => { if (a.jobId === job.id && a.id !== app.id && a.status === "pendente")
        rejectApplication(a, "vaga_preenchida", "Vaga preenchida por outro profissional"); });
      const contract = { id: uid("ctr"), jobId: job.id, companyId: me.id, freelancerId: app.freelancerId, status: "aguardando_checkin", createdAt: new Date().toISOString(), checkinAt: null, checkoutAt: null, confirmDeadlineAt: null, completedAt: null, cancelledBy: null, cancelledAt: null, dispute: null, autoReleased: false };
      db.contracts.push(contract);
      let payment = paymentOfJob(job.id);
      if (!payment) {
        const feeCents = feeFor(job.budgetCents);
        payment = { id: uid("pay"), jobId: job.id, contractId: null, companyId: me.id, freelancerId: null,
          amountCents: job.budgetCents, dailyCents: job.budgetCents, feeCents,
          totalCents: job.budgetCents + feeCents, creditAppliedCents: 0, chargedCents: job.budgetCents + feeCents,
          status: "retido_escrow_simulado", feeStatus: "retida", refundedCents: 0, creditGeneratedCents: 0,
          releasedCents: 0, feeCapturedCents: 0, createdAt: new Date().toISOString(), releasedAt: null,
          refundedAt: null, creditGeneratedAt: null, autoReleased: false };
        db.payments.push(payment);
      }
      payment.contractId = contract.id;
      payment.freelancerId = app.freelancerId;
      payment.feeStatus = "capturada_no_aceite";
      save();
      return reply(201, { contract: contractView(contract) });
    }
    if ((m = path.match(/^applications\/([^/]+)\/reject$/)) && method === "POST") {
      if (me.role !== "empresa") return err(403, "Somente a empresa recusa candidaturas.");
      const app = db.applications.find((a) => a.id === m[1]);
      if (!app || app.companyId !== me.id) return err(404, "Candidatura não encontrada.");
      if (app.status !== "pendente") return err(409, "Só é possível recusar uma candidatura pendente.");
      const REASONS = ["Perfil não combina com a vaga", "Experiência insuficiente",
        "Disponibilidade não atende", "Já escolhemos outro profissional", "Outro motivo"];
      const reason = body.reason === undefined || body.reason === "" ? ""
        : (REASONS.includes(body.reason) ? body.reason : null);
      if (reason === null) return err(400, "Selecione um motivo válido para a recusa.");
      const message = body.message === undefined || body.message === "" ? "" : textField(body.message, 1, 280);
      if (message === null) return err(400, "Mensagem muito longa (máximo 280 caracteres).");
      // Recusa manual: vaga segue aberta e escrow/taxa/crédito ficam intactos.
      rejectApplication(app, "recusada_empresa", reason || DEFAULT_REJECT_REASON, message || null);
      save();
      return reply(200, { application: { ...app, jobTitle: db.jobs.find((j) => j.id === app.jobId)?.title,
        ...partyView("freelancer", app.freelancerId), ...partyView("company", app.companyId) } });
    }

    if ((m = path.match(/^jobs\/([^/]+)\/service-contract$/)) && method === "GET") {
      const job = db.jobs.find((j) => j.id === m[1]);
      const isParty = job && (job.companyId === me.id
        || db.applications.some((a) => a.jobId === job.id && a.freelancerId === me.id)
        || db.contracts.some((c) => c.jobId === job.id && c.freelancerId === me.id));
      if (!isParty) return err(404, "Contrato não encontrado.");
      return reply(200, { serviceContract: serviceContractView(job, me) });
    }
    if ((m = path.match(/^contracts\/([^/]+)\/service-contract$/)) && method === "GET") {
      const contract = db.contracts.find((c) => c.id === m[1]);
      if (!contract || (contract.companyId !== me.id && contract.freelancerId !== me.id))
        return err(404, "Contrato não encontrado.");
      const job = db.jobs.find((j) => j.id === contract.jobId);
      if (!job) return err(404, "Contrato não encontrado.");
      return reply(200, { serviceContract: serviceContractView(job, me) });
    }
    if (path === "contracts") return reply(200, { contracts: db.contracts.filter((c) => c.companyId === me.id || c.freelancerId === me.id).map(contractView) });
    if ((m = path.match(/^contracts\/([^/]+)\/checkin-token$/)) && method === "POST") {
      const contract = db.contracts.find((c) => c.id === m[1]);
      if (!contract || contract.companyId !== me.id) return err(404, "Contrato não encontrado.");
      if (contract.status !== "aguardando_checkin") return err(409, "Check-in não está pendente.");
      for (const [n, rec] of Object.entries(db.nonces)) {
        if (rec.contractId === contract.id && !rec.usedAt) delete db.nonces[n];
        else if (rec.exp < Date.now() - 10 * 60 * 1000) delete db.nonces[n];
      }
      const nonce = randHex(24);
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
      if (!rec || rec.contractId !== payload.contractId || rec.exp < Date.now())
        return err(400, "Código inválido ou expirado. Peça um novo à empresa.");
      if (rec.freelancerId !== me.id) return err(403, "Este código foi emitido para outro freelancer.");
      if (rec.usedAt) return err(409, "Este código já foi utilizado.");
      const contract = db.contracts.find((c) => c.id === rec.contractId);
      if (!contract || contract.status !== "aguardando_checkin") return err(409, "Contrato não está aguardando check-in.");
      rec.usedAt = new Date().toISOString();
      contract.status = "em_execucao"; contract.checkinAt = rec.usedAt; save();
      return reply(200, { contract: contractView(contract), message: "Check-in confirmado. Serviço iniciado." });
    }
    if ((m = path.match(/^contracts\/([^/]+)\/(cancel|no-show|checkout|complete|dispute|dispute\/respond|dispute\/withdraw|dispute\/accept-refund)$/)) && method === "POST") {
      const contract = db.contracts.find((c) => c.id === m[1]);
      const action = m[2];
      if (!contract || (contract.companyId !== me.id && contract.freelancerId !== me.id))
        return err(404, "Contrato não encontrado.");
      const payment = paymentOfContract(contract.id);
      const isCompany = contract.companyId === me.id;
      if (action === "cancel") {
        if (contract.status !== "aguardando_checkin") return err(409, "Só é possível cancelar antes do check-in.");
        contract.status = "cancelado"; contract.cancelledBy = me.id;
        contract.cancelledAt = new Date().toISOString();
        contract.cancelReason = String(body.reason || "").trim().slice(0, 500) || null;
        if (payment) refundDailyFeeToCredit(payment, "contract.cancel_refund_credit");
      } else if (action === "no-show") {
        if (!isCompany) return err(403, "Somente a empresa registra falta.");
        if (contract.status !== "aguardando_checkin") return err(409, "Falta só pode ser registrada aguardando check-in.");
        contract.status = "falta_registrada"; contract.noShowAt = new Date().toISOString();
        if (payment) refundDailyFeeToCredit(payment, "contract.no_show_refund_credit");
      } else if (action === "checkout") {
        if (isCompany) return err(403, "Somente o freelancer marca o serviço como concluído.");
        if (contract.status !== "em_execucao") return err(409, "Serviço precisa estar em execução para concluir.");
        contract.status = "aguardando_confirmacao";
        contract.checkoutAt = new Date().toISOString();
        contract.confirmDeadlineAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      } else if (action === "complete") {
        if (!isCompany) return err(403, "Somente a empresa confirma a conclusão.");
        if (!["em_execucao", "aguardando_confirmacao"].includes(contract.status))
          return err(409, contract.status === "em_disputa"
            ? "Contrato em disputa: retire a contestação para liberar."
            : "Serviço precisa estar em execução ou aguardando confirmação.");
        releasePayment(contract, payment, false);
      } else if (action === "dispute") {
        if (!isCompany) return err(403, "Somente a empresa contesta a conclusão.");
        if (contract.status !== "aguardando_confirmacao") return err(409, "Contestação só dentro do prazo de 48h após o checkout.");
        const reason = String(body.reason || "").trim();
        if (reason.length < 5) return err(400, "Descreva o motivo da contestação.");
        contract.status = "em_disputa";
        contract.dispute = { reason: reason.slice(0, 1000), openedAt: new Date().toISOString(), openedBy: me.id, response: null, respondedAt: null };
      } else if (action === "dispute/respond") {
        if (isCompany) return err(403, "Somente o freelancer responde à contestação.");
        if (contract.status !== "em_disputa") return err(409, "Contrato não está em disputa.");
        const response = String(body.response || "").trim();
        if (response.length < 2) return err(400, "Escreva sua resposta à contestação.");
        contract.dispute.response = response.slice(0, 1000);
        contract.dispute.respondedAt = new Date().toISOString();
      } else if (action === "dispute/withdraw") {
        if (!isCompany) return err(403, "Somente a empresa retira a contestação.");
        if (contract.status !== "em_disputa") return err(409, "Contrato não está em disputa.");
        contract.dispute.withdrawnAt = new Date().toISOString();
        releasePayment(contract, payment, false);
      } else if (action === "dispute/accept-refund") {
        if (isCompany) return err(403, "Somente o freelancer aceita o estorno.");
        if (contract.status !== "em_disputa") return err(409, "Contrato não está em disputa.");
        contract.status = "cancelado"; contract.cancelledBy = me.id;
        contract.cancelledAt = new Date().toISOString();
        contract.cancelReason = "estorno_aceito_em_disputa";
        if (payment) refundDailyFeeToCredit(payment, "contract.dispute_refund_accepted");
      }
      save();
      return reply(200, { contract: contractView(contract) });
    }
    if (path === "payments") return reply(200, { payments: db.payments
      .filter((p) => p.companyId === me.id || p.freelancerId === me.id)
      .map((p) => ({ ...p, jobTitle: db.jobs.find((j) => j.id === (p.jobId || db.contracts.find((c) => c.id === p.contractId)?.jobId))?.title, freelancerName: userById(p.freelancerId)?.name, companyName: userById(p.companyId)?.name })) });

    if (path === "finance") {
      const payments = db.payments
        .filter((p) => p.companyId === me.id || p.freelancerId === me.id)
        .map((p) => ({ ...p, jobTitle: db.jobs.find((j) => j.id === (p.jobId || db.contracts.find((c) => c.id === p.contractId)?.jobId))?.title, freelancerName: userById(p.freelancerId)?.name, companyName: userById(p.companyId)?.name }));
      const held = payments.filter((p) => p.status.startsWith("retido"));
      const pendingPay = payments.filter((p) => p.status === "aguardando_pagamento_simulado");
      const moved = payments.filter((p) => !["aguardando_pagamento_simulado", "cancelado_sem_cobranca"].includes(p.status));
      const released = payments.filter((p) => p.status.startsWith("liberado"));
      const refunded = payments.filter((p) => p.status === "estornado_simulado");
      const sumBy = (list, f) => list.reduce((x, p) => x + (f(p) || 0), 0);
      // Escrow SIMULADO, igual ao backend: nenhum dinheiro real é movimentado.
      return reply(200, { simulated: true, feeRate: 0.10, totals: {
        heldCents: sumBy(held, (p) => p.totalCents ?? p.amountCents), heldCount: held.length,
        releasedCents: sumBy(released, (p) => p.releasedCents ?? p.amountCents), releasedCount: released.length,
        feeCapturedCents: sumBy(payments, (p) => p.feeCapturedCents),
        refundedCents: sumBy(refunded, (p) => p.refundedCents), refundedCount: refunded.length,
        creditGeneratedCents: sumBy(payments, (p) => p.creditGeneratedCents),
        creditBalanceCents: me.role === "empresa" ? creditBalance(me.id) : 0,
        pendingPaymentCents: sumBy(pendingPay, (p) => p.chargedCents), pendingPaymentCount: pendingPay.length,
        creditReservedCents: sumBy(pendingPay, (p) => p.creditAppliedCents),
        movedCents: sumBy(moved, (p) => p.totalCents ?? p.amountCents), count: moved.length,
      }, credits: me.role === "empresa" ? db.credits.filter((c) => c.companyId === me.id) : [], payments });
    }

    if (path === "wallet" && method === "GET") return reply(200, walletView(me));
    if (path === "wallet/withdraw" && method === "POST") {
      if (!Number.isInteger(body.amountCents) || body.amountCents <= 0)
        return err(400, "Informe um valor de saque maior que zero.");
      const keyType = pixKeyType(body.pixKey);
      if (!keyType) return err(400, "Chave Pix inválida. Use e-mail, telefone, CPF/CNPJ ou chave aleatória.");
      if (body.amountCents > walletView(me).balances.availableCents)
        return err(409, "Valor acima do saldo disponível para saque.");
      const withdrawal = { id: uid("wdr"), userId: me.id, amountCents: body.amountCents,
        pixKeyType: keyType, pixKeyMasked: maskPixKey(body.pixKey),
        status: "concluido_simulado", createdAt: new Date().toISOString() };
      db.withdrawals.push(withdrawal); save();
      return reply(201, { withdrawal, wallet: walletView(me) });
    }
    if (path === "profile/photo" && method === "POST") {
      // Só o dono altera a própria foto; validação igual à do backend.
      const photo = validatePhotoDataUrl(body.photoDataUrl ?? null);
      if (!photo.ok) return err(400, photo.error);
      me.photoDataUrl = photo.photoDataUrl; save();
      return reply(200, { user: pub(me) });
    }
    if (path === "profile") {
      const mine = (c) => c.companyId === me.id || c.freelancerId === me.id;
      const received = db.reviews.filter((r) => r.toId === me.id);
      return reply(200, { user: pub(me), stats: {
        jobs: me.role === "empresa" ? db.jobs.filter((j) => j.companyId === me.id).length : db.jobs.filter((j) => j.status === "aberta").length,
        applications: db.applications.filter((a) => me.role === "empresa" ? a.companyId === me.id : a.freelancerId === me.id).length,
        contractsActive: db.contracts.filter((c) => mine(c) && ACTIVE.includes(c.status)).length,
        contractsDone: db.contracts.filter((c) => mine(c) && c.status === "concluido").length,
        noShows: db.contracts.filter((c) => c.freelancerId === me.id && c.status === "falta_registrada").length,
        heldCents: db.payments.filter((p) => mine(p) && p.status.startsWith("retido")).reduce((x, p) => x + (p.totalCents ?? p.amountCents), 0),
        releasedCents: db.payments.filter((p) => mine(p) && p.status.startsWith("liberado")).reduce((x, p) => x + (p.releasedCents ?? p.amountCents), 0),
        creditBalanceCents: me.role === "empresa" ? creditBalance(me.id) : 0,
        ratingCount: received.length,
        ratingAvg: received.length ? Math.round((received.reduce((x, r) => x + r.rating, 0) / received.length) * 10) / 10 : null,
      } });
    }
    if (path === "reviews" && method === "GET") {
      const view = (r) => ({ ...r, fromName: userById(r.fromId)?.name, fromPhotoUrl: userById(r.fromId)?.photoDataUrl || null, toName: userById(r.toId)?.name,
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
        .forEach((a) => list.push(a.closedReason === "vaga_cancelada"
          ? { id: "n_" + a.id, icon: "🚫", tab: "candidaturas",
              title: "Vaga cancelada pela empresa", detail: `A vaga “${jobTitle(a.jobId)}” foi cancelada antes de ser preenchida. Continue explorando novas vagas.` }
          : a.closedReason === "recusada_empresa"
          ? { id: "n_" + a.id, icon: "📭", tab: "candidaturas",
              title: "Candidatura recusada",
              detail: `A empresa recusou sua candidatura para “${jobTitle(a.jobId)}”. Motivo: ${a.rejectReason || DEFAULT_REJECT_REASON}${a.rejectMessage ? ` Mensagem: “${a.rejectMessage}”` : ""}` }
          : { id: "n_" + a.id, icon: "📭", tab: "candidaturas",
              title: "Candidatura não selecionada", detail: `A vaga “${jobTitle(a.jobId)}” foi preenchida por outro profissional. Continue explorando novas vagas.` }));
      db.contracts.filter((c) => c.companyId === me.id || c.freelancerId === me.id).forEach((c) => {
        if (c.status === "aguardando_checkin") list.push({ id: "n_ctr_" + c.id, icon: "📷", tab: "contratos",
          title: me.role === "empresa" ? "Gere o código de check-in" : "Check-in pendente",
          detail: me.role === "empresa" ? `Mostre o código MF- ao freelancer na chegada para “${jobTitle(c.jobId)}”.`
            : `Na chegada, peça o código MF- à empresa para iniciar “${jobTitle(c.jobId)}”.` });
        if (c.status === "em_execucao" && me.role === "empresa") list.push({ id: "n_exec_" + c.id, icon: "🛠️", tab: "contratos",
          title: "Serviço em execução", detail: `“${jobTitle(c.jobId)}” começou. Ao terminar, confirme para liberar a diária (simulado).` });
        if (c.status === "aguardando_confirmacao") list.push({ id: "n_checkout_" + c.id, icon: "⏳", tab: "contratos",
          title: me.role === "empresa" ? "Confirme a conclusão do serviço" : "Aguardando confirmação da empresa",
          detail: me.role === "empresa"
            ? `O freelancer marcou “${jobTitle(c.jobId)}” como concluído. Confirme ou conteste até ${new Date(c.confirmDeadlineAt).toLocaleString("pt-BR")}; sem resposta, a diária é liberada automaticamente (simulado).`
            : `Você marcou “${jobTitle(c.jobId)}” como concluído. A empresa tem até ${new Date(c.confirmDeadlineAt).toLocaleString("pt-BR")} para confirmar ou contestar; depois disso a diária é liberada automaticamente (simulado).` });
        if (c.status === "em_disputa") list.push({ id: "n_dispute_" + c.id, icon: "⚠️", tab: "contratos",
          title: "Contestação aberta — pagamento congelado",
          detail: me.role === "freelancer"
            ? `A empresa contestou “${jobTitle(c.jobId)}”: ${c.dispute?.reason || ""}. Responda no contrato ou aceite o estorno.`
            : `Sua contestação de “${jobTitle(c.jobId)}” está aberta e o valor segue retido (simulado).` });
        if (c.status === "em_disputa" && c.dispute?.response && me.role === "empresa")
          list.push({ id: "n_dispute_resp_" + c.id, icon: "💬", tab: "contratos",
            title: "Freelancer respondeu à contestação", detail: `Resposta em “${jobTitle(c.jobId)}”: ${c.dispute.response}` });
        if (c.status === "cancelado" && c.cancelledBy && c.cancelledBy !== me.id)
          list.push({ id: "n_cancel_" + c.id, icon: "🚫", tab: "contratos", title: "Contrato cancelado",
            detail: `“${jobTitle(c.jobId)}” foi cancelado antes do check-in. Diária estornada à empresa e taxa convertida em crédito (simulado).` });
        if (c.status === "falta_registrada") list.push({ id: "n_noshow_" + c.id, icon: "🚷", tab: "contratos",
          title: me.role === "freelancer" ? "Falta registrada" : "Falta do freelancer registrada",
          detail: me.role === "freelancer"
            ? `A empresa registrou sua falta em “${jobTitle(c.jobId)}”. A falta fica no seu histórico.`
            : `Falta registrada em “${jobTitle(c.jobId)}”: diária estornada e taxa em crédito (simulado).` });
        if (c.status === "concluido" && !db.reviews.some((r) => r.contractId === c.id && r.fromId === me.id))
          list.push({ id: "n_rev_" + c.id, icon: "⭐", tab: "avaliacoes",
            title: "Avalie o serviço concluído", detail: `Conte como foi “${jobTitle(c.jobId)}” para fortalecer a reputação na plataforma.` });
      });
      if (me.role === "empresa") db.jobs.filter((j) => j.companyId === me.id && j.status === "aguardando_pagamento")
        .forEach((j) => list.push({ id: "n_jobpay_" + j.id, icon: "🧾", tab: "vagas",
          title: "Pagamento simulado pendente",
          detail: `A vaga “${j.title}” ainda não foi publicada: confirme o pagamento simulado em Minhas vagas para ela ficar visível aos freelancers.` }));
      db.payments.filter((p) => p.companyId === me.id && p.paidAt && p.simulatedPixCode && p.status.startsWith("retido"))
        .forEach((p) => list.push({ id: "n_paid_" + p.id, icon: "✅", tab: "vagas",
          title: "Pagamento simulado confirmado — vaga publicada",
          detail: `“${jobTitle(p.jobId)}” está aberta para candidaturas e o total está retido em escrow simulado.` }));
      db.payments.filter((p) => p.companyId === me.id && p.status === "cancelado_sem_cobranca")
        .forEach((p) => list.push({ id: "n_nopay_" + p.id, icon: "🚫", tab: "carteira",
          title: "Vaga cancelada sem cobrança (simulado)",
          detail: `“${jobTitle(p.jobId)}” foi cancelada antes do pagamento simulado: nenhuma cobrança foi feita${p.creditAppliedCents ? " e o crédito reservado foi restaurado" : ""}.` }));
      db.payments.filter((p) => (p.companyId === me.id || p.freelancerId === me.id) && p.status.startsWith("liberado"))
        .forEach((p) => list.push({ id: "n_pay_" + p.id, icon: "💸", tab: "carteira",
          title: p.autoReleased ? "Diária liberada automaticamente (simulado)" : "Pagamento liberado (simulado)",
          detail: p.autoReleased
            ? `Sem confirmação em 48h, a diária de “${jobTitle(p.jobId)}” foi liberada ao freelancer (Pix simulado) e a taxa de 10% capturada.`
            : `Diária integral de “${jobTitle(p.jobId)}” liberada ao freelancer (Pix simulado); taxa de 10% paga pela empresa.` }));
      db.payments.filter((p) => p.companyId === me.id && p.status === "estornado_simulado")
        .forEach((p) => list.push({ id: "n_refund_" + p.id, icon: "↩️", tab: "carteira",
          title: "Estorno realizado (simulado)",
          detail: `“${jobTitle(p.jobId)}”: estorno registrado${p.creditGeneratedCents ? " e crédito gerado para a próxima vaga" : ""}. Veja a Carteira.` }));
      const unread = db.messages.filter((m) => m.toId === me.id && !m.readAt);
      if (unread.length) list.push({ id: "n_msg_" + unread[unread.length - 1].id, icon: "💬", tab: "mensagens",
        title: "Mensagens não lidas", detail: `Você tem ${unread.length} mensagem(ns) não lida(s).` });
      const readIds = new Set(db.readNotifications[me.id] || []);
      return reply(200, { notifications: list.filter((n) => !readIds.has(n.id)) });
    }
    if (path === "notifications/read" && method === "POST") {
      const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
      if (ids.length > 200 || ids.some((id) => typeof id !== "string" || id.length > 100))
        return err(400, "Lista de avisos inválida.");
      const current = new Set(db.readNotifications[me.id] || []);
      ids.forEach((id) => current.add(id));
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
      .map((x) => ({ ...x, fromName: userById(x.fromId)?.name, fromPhotoUrl: userById(x.fromId)?.photoDataUrl || null, toName: userById(x.toId)?.name })) });
    if (path === "messages" && method === "POST") {
      const to = typeof body.toUserId === "string" && body.toUserId.length <= 100 ? userById(body.toUserId) : null;
      if (!to || to.id === me.id || to.role === me.role) return err(400, "Destinatário inválido.");
      // Anti-spam/golpe (igual ao backend): só com candidatura pendente/aceita
      // ou contrato entre as partes.
      const linked = db.applications.some((a) => ["pendente", "aceita"].includes(a.status)
          && ((a.companyId === me.id && a.freelancerId === to.id)
            || (a.companyId === to.id && a.freelancerId === me.id)))
        || db.contracts.some((c) => (c.companyId === me.id && c.freelancerId === to.id)
          || (c.companyId === to.id && c.freelancerId === me.id));
      if (!linked)
        return err(403, "Para conversar, é preciso uma candidatura ou contrato entre vocês. Candidate-se à vaga ou aguarde uma candidatura.");
      const text = textField(body.body, 1, 2000);
      if (!text) return err(400, "Mensagem vazia ou longa demais (máximo 2000 caracteres).");
      const msg = { id: uid("msg"), fromId: me.id, toId: to.id, body: text, createdAt: new Date().toISOString(), readAt: null };
      db.messages.push(msg); save();
      return reply(201, { message: { ...msg, fromName: me.name, fromPhotoUrl: me.photoDataUrl || null, toName: to.name } });
    }
    return err(404, "Rota não encontrada.");
  };
})();
