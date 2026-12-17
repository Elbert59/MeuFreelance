// Meu Free — frontend (SPA sem framework para o MVP). FONTE ÚNICA da interface:
// este arquivo roda no frontend separado (consome a API real em /backend) e,
// embutido por scripts/build-demo.mjs, na demo em arquivo único (mock local).
// Em produção: migrar para React/Next ou Vue/Nuxt mantendo o mesmo contrato de API,
// token em cookie httpOnly+Secure+SameSite (em vez de localStorage) e CSP restritiva.
const DEMO = window.__MEU_FREE_DEMO__ === true; // true só na demo em arquivo único
const API = localStorage.getItem("apiBase") || "http://localhost:3333";
const app = document.getElementById("app");
const topNav = document.getElementById("topNav");
function readStored(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } }
function validSession(s) {
  return s && typeof s.token === "string" && s.user && typeof s.user.id === "string"
    && typeof s.user.name === "string" && ["empresa", "freelancer"].includes(s.user.role) ? s : null;
}
let session = validSession(readStored("session"));
// Câmera do leitor de QR: stream global para poder desligar ao trocar de aba/sair.
let camStream = null;
let camScanSeq = 0;
function stopCamera() {
  camScanSeq++;
  if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
  const v = document.getElementById("cam");
  if (v) { v.srcObject = null; v.style.display = "none"; }
  const b = document.getElementById("cameraStopBtn");
  if (b) b.style.display = "none";
}
let tab = "inicio";
let authMode = "login";
let authRole = "freelancer";

const money = (cents) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (name = "?") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const STATUS = { aberta: "Aberta", preenchida: "Preenchida", pendente: "Pendente", aceita: "Aceita", recusada: "Recusada",
  aguardando_checkin: "Aguardando check-in", em_execucao: "Em execução", concluido: "Concluído",
  retido_escrow_simulado: "Retido em escrow (simulado)", liberado_simulado: "Liberado (simulado)" };
const statusLabel = (st) => STATUS[st] || String(st || "").replaceAll("_", " ");
const emptyState = (icon, title, text) => `<div class="card empty"><span class="eic" aria-hidden="true">${icon}</span><h3>${title}</h3><p>${text}</p></div>`;
const starsHtml = (n) => `<span class="rating" aria-label="${n} de 5 estrelas">${"★".repeat(n)}${"☆".repeat(5 - n)}</span>`;
function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3400);
}
async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}. A API está rodando em ${API}?`);
  return data;
}
const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body || {}) });

function renderNav() {
  topNav.innerHTML = session
    ? `<span class="navwho"><span class="avatar" aria-hidden="true">${esc(initials(session.user.name))}</span>
       <span class="who"><strong>${esc(session.user.name)}</strong><br/><span class="muted small">${session.user.role === "empresa" ? "Empresa" : "Freelancer"}</span></span></span>
       <button class="ghost" id="logoutBtn">Sair</button>`
    : `<span class="badge teal">${DEMO ? "Demonstração" : "Protótipo · escrow simulado"}</span>`;
  document.getElementById("logoutBtn")?.addEventListener("click", () => {
    stopCamera(); session = null; localStorage.removeItem("session"); localStorage.removeItem("msgTo"); tab = "inicio"; render();
  });
}

/* ---------------- Landing + login/cadastro ---------------- */
function viewAuth() {
  app.innerHTML = `
  <section class="hero">
    <div>
      <span class="badge">Pagamento retido até a entrega · Check-in por QR</span> <span class="badge teal">Novo visual · Perfil, Financeiro e Avaliações</span>
      <h1>Contrate freelancers com <span class="grad">segurança</span>, do anúncio ao pagamento.</h1>
      <p class="muted">A empresa publica a vaga, conversa com candidatos e o valor fica retido (escrow simulado).
      Na chegada, o freelancer escaneia um <strong>QR code de uso único, válido por 5 minutos</strong>,
      vinculado ao contrato dele — isso reduz fraude de presença e de identidade.</p>
      <div class="steps" aria-label="Como funciona">
        <div class="step"><b>1</b><strong>Publique ou candidate-se</strong><br/><span class="muted small">Empresa com CNPJ; freelancer com CPF ou CNPJ.</span></div>
        <div class="step"><b>2</b><strong>Valor retido</strong><br/><span class="muted small">Escrow simulado até a entrega do serviço.</span></div>
        <div class="step"><b>3</b><strong>Check-in por código</strong><br/><span class="muted small">Código MF- de uso único, válido por 5 minutos.</span></div>
        <div class="step"><b>4</b><strong>Conclua e avalie</strong><br/><span class="muted small">Pagamento liberado (simulado) e reputação registrada.</span></div>
      </div>
      <div class="card" style="margin-top:16px">
        <h3>Segurança: o que é demonstração e o que é projeto completo</h3>
        ${DEMO ? `<p class="muted" style="margin:0 0 6px"><strong>Nesta demonstração:</strong> os dados ficam só neste navegador
        (localStorage), o pagamento é um escrow <strong>simulado</strong> e as contas são de teste — <strong>não use dados reais</strong>.
        Valem aqui as regras do produto: empresa só com CNPJ, freelancer com CPF ou CNPJ (dígitos verificadores
        validados), documento mascarado e código de check-in MF- de uso único, válido por 5 minutos.</p>
        <p class="muted" style="margin:0"><strong>No projeto completo</strong> (frontend e backend separados, fora desta página):
        senhas com hash scrypt + salt, token assinado com expiração, rate-limit no login, QR assinado anti-replay
        e trilha de auditoria. Produção ainda exige KYC, 2FA, Pix via PSP licenciado e LGPD.</p>`
        : `<p class="muted" style="margin:0 0 6px"><strong>Neste protótipo</strong> (frontend e backend separados):
        senhas com hash scrypt + salt, token assinado com expiração, rate-limit no login, QR assinado anti-replay,
        documento mascarado e trilha de auditoria. Empresa só com CNPJ; freelancer com CPF ou CNPJ.</p>
        <p class="muted" style="margin:0">Ainda <strong>não é produção</strong>: dados em memória no servidor,
        pagamento em escrow <strong>simulado</strong> e contas de teste — <strong>não use dados reais</strong>.
        Produção exige KYC, 2FA, Pix via PSP licenciado e LGPD.</p>`}
      </div>
    </div>
    <div class="card">
      <div class="seg" role="tablist">
        <button data-mode="login" class="${authMode === "login" ? "active" : ""}">Entrar</button>
        <button data-mode="register" class="${authMode === "register" ? "active" : ""}">Criar conta</button>
      </div>
      ${authMode === "register" ? `
        <label>Tipo de conta</label>
        <div class="seg">
          <button data-role="empresa" class="${authRole === "empresa" ? "active" : ""}">Empresa (CNPJ)</button>
          <button data-role="freelancer" class="${authRole === "freelancer" ? "active" : ""}">Freelancer (CPF/CNPJ)</button>
        </div>
        <label for="fName">Nome completo ou razão social</label><input id="fName" autocomplete="name" />
        <label for="fDoc">${authRole === "empresa" ? "CNPJ" : "CPF ou CNPJ"}</label>
        <input id="fDoc" inputmode="numeric" placeholder="${authRole === "empresa" ? "00.000.000/0001-00" : "000.000.000-00 ou CNPJ"}" />` : ""}
      <label for="fEmail">E-mail</label><input id="fEmail" type="email" autocomplete="email" />
      <label for="fPassword">Senha</label><input id="fPassword" type="password" autocomplete="${authMode === "login" ? "current-password" : "new-password"}" />
      ${authMode === "register" ? `<p class="muted" style="font-size:13px">Mínimo 10 caracteres, com maiúscula, minúscula e número.</p>` : ""}
      <div class="row" style="margin-top:16px">
        <button id="authBtn" style="flex:1">${authMode === "login" ? "Entrar" : "Cadastrar e entrar"}</button>
      </div>
      <hr style="border:0;border-top:1px solid var(--border);margin:20px 0" />
      <p class="muted" style="font-size:13px;margin:0 0 10px">Contas de demonstração (senha <code>Demo@12345</code>):</p>
      <div class="row">
        <button class="secondary" data-demo="empresa@demo.com">Entrar como empresa</button>
        <button class="secondary" data-demo="freelancer@demo.com">Entrar como freelancer</button>
      </div>
    </div>
  </section>`;
  app.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => { authMode = b.dataset.mode; render(); });
  app.querySelectorAll("[data-role]").forEach((b) => b.onclick = () => { authRole = b.dataset.role; render(); });
  app.querySelectorAll("[data-demo]").forEach((b) => b.onclick = async () => {
    try { session = await post("/api/auth/login", { email: b.dataset.demo, password: "Demo@12345" }); saveSession(); }
    catch (e) { toast(e.message); }
  });
  document.getElementById("authBtn").onclick = async () => {
    try {
      const email = document.getElementById("fEmail").value;
      const password = document.getElementById("fPassword").value;
      session = authMode === "login"
        ? await post("/api/auth/login", { email, password })
        : await post("/api/auth/register", { role: authRole, name: document.getElementById("fName").value, document: document.getElementById("fDoc").value, email, password });
      saveSession();
    } catch (e) { toast(e.message); }
  };
}
function saveSession() { localStorage.setItem("session", JSON.stringify(session)); tab = "inicio"; render(); toast(`Bem-vindo(a), ${session.user.name}!`); }

/* ---------------- Dashboards ---------------- */
const TABS = {
  empresa: [["inicio", "Visão geral"], ["vagas", "Minhas vagas"], ["publicar", "Publicar vaga"], ["candidaturas", "Candidaturas"], ["contratos", "Contratos e QR"], ["pagamentos", "Financeiro"], ["mensagens", "Mensagens"], ["notificacoes", "Notificações"], ["avaliacoes", "Avaliações"], ["perfil", "Perfil"]],
  freelancer: [["inicio", "Visão geral"], ["vagas", "Vagas disponíveis"], ["candidaturas", "Minhas candidaturas"], ["contratos", "Contratos e check-in"], ["pagamentos", "Financeiro"], ["mensagens", "Mensagens"], ["notificacoes", "Notificações"], ["avaliacoes", "Avaliações"], ["perfil", "Perfil"]],
};
const BOTTOM = [["inicio", "🏠", "Início"], ["vagas", "💼", "Vagas"], ["contratos", "📷", "Contratos"], ["mensagens", "💬", "Mensagens"], ["perfil", "👤", "Perfil"]];
async function viewDashboard() {
  const role = session.user.role;
  app.innerHTML = `<div class="dashhead"><span class="avatar big" aria-hidden="true">${esc(initials(session.user.name))}</span>
    <div><h1>${role === "empresa" ? "Dashboard da empresa" : "Área do freelancer"}</h1>
    <p class="muted" style="margin:4px 0 0">${esc(session.user.name)} · ${esc(session.user.documentType || "Documento")} ${esc(session.user.documentMasked || "")}</p></div></div>
    <nav class="tabs" aria-label="Seções">${TABS[role].map(([id, label]) => `<button data-tab="${id}" class="${tab === id ? "active" : ""}" ${tab === id ? 'aria-current="page"' : ""}>${label}</button>`).join("")}</nav>
    <section id="panel"><p class="muted">Carregando…</p></section>
    <nav class="bottomnav" aria-label="Navegação principal">${BOTTOM.map(([id, icon, label]) =>
      `<button data-tab="${id}" class="${tab === id ? "active" : ""}" ${tab === id ? 'aria-current="page"' : ""}><span class="bic" aria-hidden="true">${icon}</span>${label}</button>`).join("")}</nav>`;
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo({ top: 0 }); });
  const panel = document.getElementById("panel");
  try {
    if (tab === "inicio") return panelInicio(panel, role);
    if (tab === "vagas") return panelVagas(panel, role);
    if (tab === "publicar") return panelPublicar(panel);
    if (tab === "candidaturas") return panelCandidaturas(panel, role);
    if (tab === "contratos") return panelContratos(panel, role);
    if (tab === "pagamentos") return panelPagamentos(panel, role);
    if (tab === "mensagens") return panelMensagens(panel);
    if (tab === "notificacoes") return panelNotificacoes(panel);
    if (tab === "avaliacoes") return panelAvaliacoes(panel);
    if (tab === "perfil") return panelPerfil(panel, role);
  } catch (e) { panel.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}

async function panelInicio(panel, role) {
  const [d, notif] = await Promise.all([api("/api/dashboard"), api("/api/notifications").catch(() => ({ notifications: [] }))]);
  panel.innerHTML = `<div class="stats">
    <div class="card stat"><span class="muted">${role === "empresa" ? "Vagas abertas" : "Vagas disponíveis"}</span><b>${d.openJobs}</b></div>
    <div class="card stat"><span class="muted">Candidaturas</span><b>${d.applications}</b></div>
    <div class="card stat"><span class="muted">Contratos ativos</span><b>${d.activeContracts}</b></div>
    <div class="card stat"><span class="muted">Retido em escrow (simulado)</span><b>${money(d.paymentsHeldCents)}</b></div>
    <div class="card stat"><span class="muted">Mensagens não lidas</span><b>${d.messages}</b></div></div>
    ${notif.notifications.length ? `<div class="card" style="border-color:#f3d9a4;background:#fffaf0"><h3>🔔 ${notif.notifications.length} aviso(s) para você</h3>
      <p class="muted" style="margin:0 0 12px">${esc(notif.notifications[0].title)} — ${esc(notif.notifications[0].detail)}</p>
      <button class="secondary" data-goto="notificacoes">Ver notificações</button></div>` : ""}
    <div class="quick">
      ${role === "empresa"
        ? `<button data-goto="publicar"><strong>➕ Publicar vaga</strong><span>Anuncie um serviço em minutos.</span></button>
           <button data-goto="candidaturas"><strong>📥 Candidaturas</strong><span>Aceite e retenha o pagamento (simulado).</span></button>`
        : `<button data-goto="vagas"><strong>💼 Ver vagas</strong><span>Encontre serviços abertos para você.</span></button>
           <button data-goto="contratos"><strong>📷 Fazer check-in</strong><span>Use o código MF- da empresa na chegada.</span></button>`}
      <button data-goto="pagamentos"><strong>💰 Financeiro</strong><span>Valores retidos e liberados (simulados).</span></button>
      <button data-goto="perfil"><strong>👤 Meu perfil</strong><span>Conta, documento mascarado e reputação.</span></button>
    </div>
    <div class="card"><h3>Como funciona</h3><ol class="muted" style="line-height:1.8">
      <li>Empresa publica a vaga e o freelancer se candidata.</li>
      <li>Ao aceitar, o valor fica <strong>retido</strong> (escrow) — ninguém recebe antes da entrega.</li>
      <li>Na chegada, a empresa mostra o <strong>QR de check-in</strong> e o freelancer escaneia para iniciar.</li>
      <li>Ao concluir, a empresa confirma, o pagamento é liberado (simulado) e os dois se avaliam.</li></ol></div>`;
  panel.querySelectorAll("[data-goto]").forEach((b) => b.onclick = () => { tab = b.dataset.goto; render(); window.scrollTo({ top: 0 }); });
}

async function panelVagas(panel, role) {
  const { jobs } = await api("/api/jobs");
  const visible = role === "empresa" ? jobs.filter((j) => j.companyId === session.user.id) : jobs;
  panel.innerHTML = `
    ${role === "freelancer" ? `<div class="row" style="margin-bottom:14px"><input id="search" type="search" aria-label="Buscar vagas" placeholder="Buscar por título, categoria ou cidade…" style="flex:1" /></div>` : ""}
    <div class="grid" id="jobGrid">${visible.map((j) => jobCard(j, role)).join("") || emptyState("💼", "Nenhuma vaga por aqui ainda", role === "empresa" ? "Publique a primeira vaga na aba Publicar vaga." : "Volte em breve: novas vagas aparecem aqui.")}</div>`;
  bindJobButtons(panel);
  document.getElementById("search")?.addEventListener("input", async (e) => {
    const { jobs: found } = await api(`/api/jobs?q=${encodeURIComponent(e.target.value)}`);
    document.getElementById("jobGrid").innerHTML = found.map((j) => jobCard(j, role)).join("") || emptyState("🔎", "Nada encontrado", "Tente outro termo de busca.");
    bindJobButtons(panel);
  });
}
const jobCard = (j, role) => `<article class="card hover">
  <span class="badge">${esc(j.category)}</span> <span class="badge ok">${esc(statusLabel(j.status))}</span>
  <h3 style="margin-top:10px">${esc(j.title)}</h3>
  <p class="muted">${esc(j.companyName)} · ${esc(j.location)}</p>
  <p>${esc(j.description)}</p>
  <div class="row spread"><span class="price">${money(j.budgetCents)}</span>
  ${role === "freelancer" ? `<span class="row"><button data-apply="${j.id}">Candidatar-se</button>
    <button class="secondary" data-msg="${j.companyId}" data-name="${esc(j.companyName)}">Mensagem</button></span>` : ""}</div></article>`;
function bindJobButtons(panel) {
  panel.querySelectorAll("[data-apply]").forEach((b) => b.onclick = async () => {
    try { await post(`/api/jobs/${b.dataset.apply}/apply`, { message: "Olá! Tenho interesse e disponibilidade para este serviço." }); toast("Candidatura enviada!"); }
    catch (e) { toast(e.message); }
  });
  panel.querySelectorAll("[data-msg]").forEach((b) => b.onclick = () => {
    localStorage.setItem("msgTo", JSON.stringify({ id: b.dataset.msg, name: b.dataset.name }));
    tab = "mensagens"; render();
  });
}

function panelPublicar(panel) {
  panel.innerHTML = `<div class="card" style="max-width:640px"><h2>Anunciar vaga</h2>
    <label for="jTitle">Título</label><input id="jTitle" placeholder="Ex.: Instalação de ar-condicionado" />
    <label for="jCategory">Categoria</label><input id="jCategory" placeholder="Ex.: Manutenção" />
    <label for="jLocation">Local</label><input id="jLocation" placeholder="Ex.: São Paulo/SP — presencial" />
    <label for="jBudget">Valor do serviço (R$)</label><input id="jBudget" type="number" min="1" step="0.01" placeholder="500,00" />
    <label for="jDesc">Descrição</label><textarea id="jDesc" placeholder="Escopo, prazo e requisitos. Lembrete: check-in por QR na chegada."></textarea>
    <button id="publishBtn" style="margin-top:16px">Publicar vaga</button></div>`;
  document.getElementById("publishBtn").onclick = async () => {
    try {
      await post("/api/jobs", {
        title: jTitle.value, category: jCategory.value, location: jLocation.value,
        description: jDesc.value, budgetCents: Math.round(Number(jBudget.value) * 100),
      });
      toast("Vaga publicada!"); tab = "vagas"; render();
    } catch (e) { toast(e.message); }
  };
}

async function panelCandidaturas(panel, role) {
  const { applications } = await api("/api/applications");
  panel.innerHTML = `<div class="grid">${applications.map((a) => `<article class="card">
    <span class="badge ${a.status === "aceita" ? "ok" : a.status === "recusada" ? "bad" : "warn"}">${esc(statusLabel(a.status))}</span>
    <h3 style="margin-top:10px">${esc(a.jobTitle || "Vaga")}</h3>
    <p class="muted">${role === "empresa" ? `Candidato: ${esc(a.freelancerName || "")}` : `Empresa: ${esc(a.companyName || "")}`}</p>
    <p>${esc(a.message || "")}</p>
    ${role === "empresa" && a.status === "pendente" ? `<div class="row">
      <button data-accept="${a.id}">Aceitar e reter pagamento</button>
      <button class="secondary" data-msg="${a.freelancerId}" data-name="${esc(a.freelancerName || "")}">Mensagem</button></div>` : ""}
  </article>`).join("") || emptyState("📥", "Nenhuma candidatura ainda", role === "empresa" ? "Quando um freelancer se candidatar, ele aparece aqui." : "Candidate-se a uma vaga para acompanhar aqui.")}</div>`;
  panel.querySelectorAll("[data-accept]").forEach((b) => b.onclick = async () => {
    try { await post(`/api/applications/${b.dataset.accept}/accept`); toast("Contrato criado e pagamento retido (simulado). Gere o QR em Contratos."); tab = "contratos"; render(); }
    catch (e) { toast(e.message); }
  });
  bindJobButtons(panel);
}

async function panelContratos(panel, role) {
  const { contracts } = await api("/api/contracts");
  panel.innerHTML = `<div class="grid">${contracts.map((c) => `<article class="card" id="ctr-${c.id}">
    <span class="badge ${c.status === "concluido" ? "ok" : "warn"}">${esc(statusLabel(c.status))}</span>
    <h3 style="margin-top:10px">${esc(c.jobTitle || "Serviço")}</h3>
    <p class="muted">${esc(c.companyName || "")} × ${esc(c.freelancerName || "")}</p>
    <p>Pagamento: <strong>${c.payment ? money(c.payment.amountCents) : "—"}</strong>
       <span class="muted">(${esc(statusLabel(c.payment?.status || ""))})</span></p>
    ${c.checkinAt ? `<p class="muted">Check-in: ${new Date(c.checkinAt).toLocaleString("pt-BR")}</p>` : ""}
    <div class="row">
      ${role === "empresa" && c.status === "aguardando_checkin" ? `<button data-qr="${c.id}">Gerar QR de check-in</button>` : ""}
      ${role === "empresa" && c.status === "em_execucao" ? `<button data-complete="${c.id}">Concluir e liberar pagamento</button>` : ""}
    </div><div class="qrbox" id="qr-${c.id}"></div></article>`).join("")
    || emptyState("🤝", "Nenhum contrato ainda", role === "empresa" ? "Aceite uma candidatura para criar o primeiro contrato." : "Candidate-se a uma vaga para começar.")}</div>
    ${role === "freelancer" ? `<div class="card" style="margin-top:18px;max-width:640px"><h3>Check-in por QR code</h3>
      <p class="muted">Na empresa, escaneie o QR exibido por ela. Neste protótipo web, cole o código do QR
      (ou use a câmera, se o navegador suportar leitura de código de barras).</p>
      <label for="checkinToken">Código de check-in (começa com MF-)</label><textarea id="checkinToken" placeholder="Cole aqui o código MF-…"></textarea>
      <div class="row" style="margin-top:12px"><button id="checkinBtn">Confirmar chegada e iniciar serviço</button>
      <button class="secondary" id="cameraBtn">Usar câmera</button>
      <button class="secondary" id="cameraStopBtn" style="display:none">Desligar câmera</button></div>
      <video id="cam" playsinline style="width:100%;border-radius:12px;margin-top:12px;display:none"></video></div>` : ""}`;

  panel.querySelectorAll("[data-qr]").forEach((b) => b.onclick = async () => {
    try {
      const { qrSvg, token, expiresInSeconds } = await post(`/api/contracts/${b.dataset.qr}/checkin-token`);
      document.getElementById(`qr-${b.dataset.qr}`).innerHTML =
        `${qrSvg}<p class="muted">Válido por ${expiresInSeconds / 60} minutos · uso único<br/>Código para teste: <code>${esc(token)}</code></p>`;
    } catch (e) { toast(e.message); }
  });
  panel.querySelectorAll("[data-complete]").forEach((b) => b.onclick = async () => {
    try { await post(`/api/contracts/${b.dataset.complete}/complete`); toast("Serviço concluído e pagamento liberado (simulado)."); render(); }
    catch (e) { toast(e.message); }
  });
  document.getElementById("checkinBtn")?.addEventListener("click", async () => {
    try {
      const r = await post("/api/checkin", { token: document.getElementById("checkinToken").value });
      toast(r.message); render();
    } catch (e) { toast(e.message); }
  });
  document.getElementById("cameraStopBtn")?.addEventListener("click", () => { stopCamera(); toast("Câmera desligada."); });
  document.getElementById("cameraBtn")?.addEventListener("click", async () => {
    // BarcodeDetector: disponível em Chrome/Android. Fallback = colar o código.
    if (!("BarcodeDetector" in window)) return toast("Este navegador não lê QR pela câmera. Cole o código acima.");
    stopCamera();
    const seq = ++camScanSeq;
    try {
      const video = document.getElementById("cam");
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      // Se trocou de aba enquanto a câmera abria, desliga na hora.
      if (seq !== camScanSeq || !document.body.contains(video)) { stopCamera(); return; }
      video.srcObject = camStream;
      video.style.display = "block";
      document.getElementById("cameraStopBtn").style.display = "";
      await video.play();
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      const tick = async () => {
        if (seq !== camScanSeq || !camStream) return;
        const codes = await detector.detect(video).catch(() => []);
        if (seq !== camScanSeq || !camStream) return;
        if (codes[0]?.rawValue) {
          document.getElementById("checkinToken").value = codes[0].rawValue;
          stopCamera();
          toast("QR lido! Toque em confirmar chegada.");
          return;
        }
        requestAnimationFrame(tick);
      };
      tick();
    } catch { stopCamera(); toast("Não foi possível abrir a câmera."); }
  });
}

async function panelPagamentos(panel, role) {
  const { totals, payments } = await api("/api/finance");
  panel.innerHTML = `<h2>Financeiro <span class="badge warn">escrow simulado</span></h2>
  <div class="stats">
    <div class="card stat"><span class="muted">🔒 Retido em escrow</span><b>${money(totals.heldCents)}</b><span class="muted small">${totals.heldCount} pagamento(s) aguardando conclusão</span></div>
    <div class="card stat"><span class="muted">✅ Liberado</span><b>${money(totals.releasedCents)}</b><span class="muted small">${totals.releasedCount} pagamento(s) concluído(s)</span></div>
    <div class="card stat"><span class="muted">🧾 Total movimentado</span><b>${money(totals.movedCents)}</b><span class="muted small">${totals.count} registro(s) ${DEMO ? "nesta demonstração" : "neste protótipo"}</span></div>
  </div>
  <div class="grid">${payments.map((p) => `<article class="card hover">
    <span class="badge ${p.status.startsWith("liberado") ? "ok" : "warn"}">${esc(statusLabel(p.status))}</span>
    <h3 style="margin-top:10px">${esc(p.jobTitle || "Serviço")}</h3>
    <p class="muted">${role === "empresa" ? `Para: ${esc(p.freelancerName || "")}` : `De: ${esc(p.companyName || "")}`}</p>
    <span class="price">${money(p.amountCents)}</span>
    <p class="muted">${p.releasedAt ? `Liberado em ${new Date(p.releasedAt).toLocaleString("pt-BR")}` : "Retido até a conclusão do serviço."}</p>
  </article>`).join("") || emptyState("💰", "Nenhum movimento ainda", "Quando um contrato for criado, o valor retido aparece aqui.")}</div>
  <p class="muted">Valores simulados, calculados a partir dos contratos ${DEMO ? "desta demonstração" : "deste protótipo"}. Em produção, o dinheiro fica com um PSP licenciado (Pix/cartão com split), nunca na conta da plataforma sem autorização do Banco Central.</p>`;
}

async function panelNotificacoes(panel) {
  const { notifications } = await api("/api/notifications");
  panel.innerHTML = `<div class="row spread"><h2>Notificações</h2>
    ${notifications.length ? `<button class="secondary" id="markAllRead">Marcar todas como lidas</button>` : ""}</div>
    <p class="muted">Avisos gerados a partir do estado atual da sua conta. Avisos lidos não voltam a aparecer.</p>
    ${notifications.map((n) => `<div class="notif"><span class="nic" aria-hidden="true">${n.icon}</span>
      <div style="flex:1"><strong>${esc(n.title)}</strong><br/><span class="muted">${esc(n.detail)}</span></div>
      <span class="row"><button class="secondary" data-open="${esc(n.id)}" data-goto="${esc(n.tab)}">Abrir</button>
      <button class="ghost" data-read="${esc(n.id)}">Marcar como lida</button></span></div>`).join("")
      || emptyState("🔔", "Tudo em dia", "Nenhum aviso pendente por aqui.")}`;
  const markRead = async (ids) => { try { await post("/api/notifications/read", { ids }); } catch { /* aviso some na próxima leitura */ } };
  panel.querySelectorAll("[data-open]").forEach((b) => b.onclick = async () => {
    await markRead([b.dataset.open]); tab = b.dataset.goto; render(); window.scrollTo({ top: 0 });
  });
  panel.querySelectorAll("[data-read]").forEach((b) => b.onclick = async () => {
    await markRead([b.dataset.read]); toast("Notificação marcada como lida."); render();
  });
  document.getElementById("markAllRead")?.addEventListener("click", async () => {
    await markRead(notifications.map((n) => n.id)); toast("Todas as notificações marcadas como lidas."); render();
  });
}

async function panelAvaliacoes(panel) {
  const { received, given, pending } = await api("/api/reviews");
  const avg = received.length ? (received.reduce((x, r) => x + r.rating, 0) / received.length).toFixed(1).replace(".", ",") : null;
  panel.innerHTML = `<h2>Avaliações e reputação</h2>
    <div class="stats"><div class="card stat"><span class="muted">⭐ Sua média</span><b>${avg || "—"}</b>
      <span class="muted small">${received.length} avaliação(ões) recebida(s)</span></div>
      <div class="card stat"><span class="muted">✍️ Avaliações feitas</span><b>${given.length}</b>
      <span class="muted small">${pending.length} aguardando você</span></div></div>
    ${pending.length ? `<h3 style="margin:20px 0 12px">Avaliar serviços concluídos</h3>
      <div class="grid">${pending.map((c) => `<article class="card">
        <h3>${esc(c.jobTitle || "Serviço")}</h3>
        <p class="muted">Como foi trabalhar com ${esc(c.counterpartName || "a outra parte")}?</p>
        <div class="stars" role="radiogroup" aria-label="Nota de 1 a 5 estrelas" data-stars="${c.contractId}">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} estrela(s)">★</button>`).join("")}</div>
        <label for="rev-${c.contractId}">Comentário (opcional)</label>
        <textarea id="rev-${c.contractId}" maxlength="500" placeholder="Pontualidade, qualidade, comunicação…"></textarea>
        <button data-review="${c.contractId}" style="margin-top:12px">Enviar avaliação</button>
      </article>`).join("")}</div>` : ""}
    <h3 style="margin:24px 0 12px">Recebidas</h3>
    <div class="grid">${received.map((r) => `<article class="card hover">${starsHtml(r.rating)}
      <h3 style="margin-top:8px">${esc(r.jobTitle || "Serviço")}</h3>
      <p>${esc(r.comment || "Sem comentário.")}</p>
      <p class="muted small">De ${esc(r.fromName || "")} · ${new Date(r.createdAt).toLocaleDateString("pt-BR")}</p></article>`).join("")
      || emptyState("⭐", "Nenhuma avaliação recebida", "Conclua um serviço para começar sua reputação.")}</div>
    ${given.length ? `<h3 style="margin:24px 0 12px">Feitas por você</h3>
    <div class="grid">${given.map((r) => `<article class="card">${starsHtml(r.rating)}
      <h3 style="margin-top:8px">${esc(r.jobTitle || "Serviço")}</h3>
      <p>${esc(r.comment || "Sem comentário.")}</p>
      <p class="muted small">Para ${esc(r.toName || "")} · ${new Date(r.createdAt).toLocaleDateString("pt-BR")}</p></article>`).join("")}</div>` : ""}`;
  const chosen = {};
  panel.querySelectorAll("[data-stars]").forEach((group) => {
    group.querySelectorAll("[data-star]").forEach((b) => b.onclick = () => {
      chosen[group.dataset.stars] = Number(b.dataset.star);
      group.querySelectorAll("[data-star]").forEach((x) => x.classList.toggle("on", Number(x.dataset.star) <= chosen[group.dataset.stars]));
    });
  });
  panel.querySelectorAll("[data-review]").forEach((b) => b.onclick = async () => {
    const rating = chosen[b.dataset.review];
    if (!rating) return toast("Escolha de 1 a 5 estrelas para avaliar.");
    try {
      await post("/api/reviews", { contractId: b.dataset.review, rating,
        comment: document.getElementById(`rev-${b.dataset.review}`).value });
      toast("Avaliação registrada. Obrigado!"); render();
    } catch (e) { toast(e.message); }
  });
}

async function panelPerfil(panel, role) {
  const { user, stats } = await api("/api/profile");
  panel.innerHTML = `<h2>Perfil</h2>
  <div class="grid">
    <div class="card"><div class="dashhead"><span class="avatar big" aria-hidden="true">${esc(initials(user.name))}</span>
      <div><h3 style="font-size:20px">${esc(user.name)}</h3>
      <span class="badge ${role === "empresa" ? "" : "teal"}">${role === "empresa" ? "Empresa" : "Freelancer"}</span>
      ${stats.ratingAvg ? ` <span class="rating">★ ${String(stats.ratingAvg).replace(".", ",")}</span> <span class="muted small">(${stats.ratingCount} avaliação(ões))</span>` : ` <span class="muted small">Sem avaliações ainda</span>`}
      </div></div>
      <dl class="kv">
        <dt>E-mail</dt><dd>${esc(user.email)}</dd>
        <dt>Documento</dt><dd>${esc(user.documentType || "")} ${esc(user.documentMasked || "")} <span class="muted small">(mascarado)</span></dd>
        <dt>Conta</dt><dd>${user.email.endsWith("@demo.com") ? "Demonstração" : DEMO ? "Criada nesta demo (dados só neste navegador)" : "Criada neste protótipo (dados em memória no servidor)"}</dd>
      </dl>
      <p class="muted small">O documento completo nunca é exibido para outros usuários. Em produção: KYC, verificação de e-mail/telefone e 2FA.</p></div>
    <div class="card"><h3>Sua atividade ${DEMO ? "nesta demonstração" : "neste protótipo"}</h3>
      <dl class="kv">
        <dt>${role === "empresa" ? "Vagas publicadas" : "Vagas abertas"}</dt><dd>${stats.jobs}</dd>
        <dt>Candidaturas</dt><dd>${stats.applications}</dd>
        <dt>Contratos ativos</dt><dd>${stats.contractsActive}</dd>
        <dt>Serviços concluídos</dt><dd>${stats.contractsDone}</dd>
        <dt>Retido em escrow</dt><dd>${money(stats.heldCents)} <span class="muted small">(simulado)</span></dd>
        <dt>Liberado</dt><dd>${money(stats.releasedCents)} <span class="muted small">(simulado)</span></dd>
      </dl>
      <div class="row"><button class="secondary" data-goto="pagamentos">Ver financeiro</button>
      <button class="secondary" data-goto="avaliacoes">Ver avaliações</button></div></div>
    <div class="card"><h3>🔒 Segurança da conta</h3>
      <ul class="clean muted">
        <li>${role === "empresa" ? "Empresa somente com CNPJ" : "Freelancer com CPF ou CNPJ"} — dígitos verificadores validados no cadastro.</li>
        <li>Check-in com código MF- de uso único, válido por 5 minutos.</li>
        <li>Pagamento retido (escrow simulado) até a conclusão.</li>
        <li>${DEMO ? "Nesta demo os dados ficam só neste navegador; não use dados reais." : "Dados em memória no servidor e escrow simulado; não use dados reais."}</li>
      </ul></div>
  </div>`;
  panel.querySelectorAll("[data-goto]").forEach((b) => b.onclick = () => { tab = b.dataset.goto; render(); window.scrollTo({ top: 0 }); });
}

async function panelMensagens(panel) {
  const { messages } = await api("/api/messages");
  const unreadIds = new Set(messages.filter((m) => m.toId === session.user.id && !m.readAt).map((m) => m.id));
  if (unreadIds.size) await post("/api/messages/read").catch(() => {});
  const targetRaw = readStored("msgTo");
  const target = targetRaw && typeof targetRaw.id === "string" && typeof targetRaw.name === "string" ? targetRaw : null;
  panel.innerHTML = `<div class="card" style="max-width:760px"><h2>Mensagens${unreadIds.size ? ` <span class="badge">${unreadIds.size} nova(s)</span>` : ""}</h2>
    ${messages.map((m) => `<div class="msg ${m.fromId === session.user.id ? "mine" : ""}"><strong>${m.fromId === session.user.id ? "Você" : esc(m.fromName || "")}</strong>${unreadIds.has(m.id) ? ` <span class="badge teal">nova</span>` : ""}
      <span class="muted">· ${new Date(m.createdAt).toLocaleString("pt-BR")}</span><br/>${esc(m.body)}
      ${m.fromId !== session.user.id ? `<br/><button class="ghost" data-reply="${m.fromId}" data-name="${esc(m.fromName || "")}">Responder</button>` : ""}</div>`).join("")
      || emptyState("💬", "Nenhuma mensagem ainda", "Abra uma vaga ou candidatura e toque em Mensagem.")}
    <hr style="border:0;border-top:1px solid var(--border);margin:18px 0" />
    <label for="msgBody">Enviar para ${target ? esc(target.name) : "…"}</label>
    <textarea id="msgBody" placeholder="Escreva sua mensagem (evite compartilhar dados pessoais fora da plataforma)"></textarea>
    <button id="sendMsg" style="margin-top:12px" ${target ? "" : "disabled"}>Enviar mensagem</button>
    ${target ? "" : `<p class="muted">Abra uma vaga ou candidatura e toque em “Mensagem” para escolher o destinatário.</p>`}</div>`;
  panel.querySelectorAll("[data-reply]").forEach((b) => b.onclick = () => {
    localStorage.setItem("msgTo", JSON.stringify({ id: b.dataset.reply, name: b.dataset.name })); render();
  });
  document.getElementById("sendMsg")?.addEventListener("click", async () => {
    try { await post("/api/messages", { toUserId: target.id, body: document.getElementById("msgBody").value }); toast("Mensagem enviada!"); render(); }
    catch (e) { toast(e.message); }
  });
}

function render() { stopCamera(); renderNav(); session ? viewDashboard() : viewAuth(); }
render();

