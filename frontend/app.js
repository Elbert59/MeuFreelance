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
const STATUS = { aguardando_pagamento: "Aguardando pagamento (simulado)", aberta: "Aberta", preenchida: "Preenchida", cancelada: "Cancelada", pendente: "Pendente", aceita: "Aceita", recusada: "Recusada",
  aguardando_checkin: "Aguardando check-in", em_execucao: "Em execução", aguardando_confirmacao: "Aguardando confirmação (48h)",
  em_disputa: "Em disputa — pagamento congelado", concluido: "Concluído", cancelado: "Cancelado", falta_registrada: "Falta registrada",
  aguardando_pagamento_simulado: "Aguardando pagamento simulado", cancelado_sem_cobranca: "Cancelado sem cobrança",
  retido_escrow_simulado: "Retido em escrow (simulado)", liberado_simulado: "Liberado (simulado)", estornado_simulado: "Estornado (simulado)" };
// Quebra diária + taxa de 10% (só da empresa) = total. Diária integral do freelancer.
const feeOf = (dailyCents) => Math.round(dailyCents * 0.10);
const breakdown = (dailyCents, feeCents, totalCents) =>
  `Diária <strong>${money(dailyCents)}</strong> + taxa Meu Free (10%, só da empresa) <strong>${money(feeCents ?? feeOf(dailyCents))}</strong> = total <strong>${money(totalCents ?? dailyCents + feeOf(dailyCents))}</strong>`;
const rulesHtml = `<div class="card"><h3>💰 Taxa, estorno e prazos — regras claras</h3>
  <dl class="kv">
    <dt>Taxa da plataforma</dt><dd>10% sobre a diária, paga <strong>só pela empresa</strong>. Ex.: diária de R$ 100,00 → taxa de R$ 10,00 → empresa paga R$ 110,00 e o freelancer recebe os R$ 100,00 integrais.</dd>
    <dt>Pagamento simulado antes de publicar</dt><dd>Ao criar a vaga, a empresa confirma o <strong>pagamento simulado</strong> (diária + taxa de 10% − crédito, se houver) numa tela de Pix simulado. Só depois de confirmar a vaga é publicada e o total fica retido em escrow simulado. Cancelar antes de pagar não cobra nada e o crédito reservado volta. A taxa só é capturada quando um freelancer é aceito.</dd>
    <dt>Vaga não preenchida</dt><dd>A empresa pode cancelar a vaga aberta e recebe <strong>estorno de 100%</strong> (diária + taxa).</dd>
    <dt>Cancelamento antes do check-in</dt><dd>Diária estornada 100% para a empresa e a taxa vira <strong>crédito</strong> para a próxima vaga.</dd>
    <dt>Falta do freelancer</dt><dd>Empresa registra a falta: diária estornada, taxa em crédito e a falta fica no histórico do freelancer.</dd>
    <dt>Conclusão</dt><dd>O freelancer marca o serviço como concluído e a empresa tem <strong>48 horas</strong> para confirmar ou contestar. Sem resposta, a diária é liberada automaticamente (Pix simulado).</dd>
    <dt>Contestação</dt><dd>Dentro das 48h, a empresa pode contestar com motivo: o pagamento fica congelado, o freelancer responde e as saídas são retirar a contestação (libera) ou o freelancer aceitar o estorno.</dd>
  </dl>
  <p class="muted small">Valores simulados neste protótipo — nenhum Pix real é feito. Em produção, o split diária/taxa é feito por PSP licenciado.</p></div>`;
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
      <span class="badge">Pagamento retido até a entrega · Check-in por QR</span> <span class="badge teal">Taxa de 10% só da empresa · diária integral do freelancer</span>
      <h1>Contrate freelancers com <span class="grad">segurança</span>, do anúncio ao pagamento.</h1>
      <p class="muted">A empresa cria a vaga e confirma o <strong>pagamento simulado</strong> da diária + <strong>taxa de 10%</strong> (ex.: diária de R$ 100,00 + taxa de R$ 10,00 = R$ 110,00) antes de publicar; só então o total fica retido em escrow simulado e o freelancer recebe a diária integral. Vaga não preenchida pode ser cancelada com <strong>estorno de 100%</strong>.
      Na chegada, o freelancer escaneia um <strong>QR code de uso único, válido por 5 minutos</strong>,
      vinculado ao contrato dele — isso reduz fraude de presença e de identidade.</p>
      <div class="steps" aria-label="Como funciona">
        <div class="step"><b>1</b><strong>Publique ou candidate-se</strong><br/><span class="muted small">Empresa com CNPJ; freelancer com CPF ou CNPJ.</span></div>
        <div class="step"><b>2</b><strong>Pague (simulado) e publique</strong><br/><span class="muted small">Pagamento simulado de diária + taxa de 10% (só da empresa); total retido em escrow simulado até a entrega.</span></div>
        <div class="step"><b>3</b><strong>Check-in por código</strong><br/><span class="muted small">Código MF- de uso único, válido por 5 minutos.</span></div>
        <div class="step"><b>4</b><strong>Conclua e avalie</strong><br/><span class="muted small">Empresa confirma em até 48h (ou libera automático) e os dois se avaliam.</span></div>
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
      <div style="margin-top:16px">${rulesHtml}</div>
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
  empresa: [["inicio", "Visão geral"], ["vagas", "Minhas vagas"], ["publicar", "Publicar vaga"], ["candidaturas", "Candidaturas"], ["contratos", "Contratos e QR"], ["pagamentos", "Financeiro"], ["mensagens", "Mensagens"], ["notificacoes", "Notificações"], ["avaliacoes", "Avaliações"], ["perfil", "Perfil"], ["regras", "Regras e taxa"]],
  freelancer: [["inicio", "Visão geral"], ["vagas", "Vagas disponíveis"], ["candidaturas", "Minhas candidaturas"], ["contratos", "Contratos e check-in"], ["pagamentos", "Financeiro"], ["mensagens", "Mensagens"], ["notificacoes", "Notificações"], ["avaliacoes", "Avaliações"], ["perfil", "Perfil"], ["regras", "Regras e taxa"]],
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
    if (tab === "regras") { panel.innerHTML = `<h2>Regras e taxa</h2>${rulesHtml}`; return; }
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
    ${role === "empresa" && d.pendingPayments ? `<div class="card" style="border-color:#f3d9a4;background:#fffaf0"><h3>🧾 ${d.pendingPayments} vaga(s) aguardando pagamento simulado</h3>
      <p class="muted" style="margin:0 0 12px">Elas ainda não estão visíveis para freelancers. Confirme o pagamento simulado para publicar, ou cancele sem cobrança.</p>
      <button class="secondary" data-goto="vagas">Ver minhas vagas</button></div>` : ""}
    ${notif.notifications.length ? `<div class="card" style="border-color:#f3d9a4;background:#fffaf0"><h3>🔔 ${notif.notifications.length} aviso(s) para você</h3>
      <p class="muted" style="margin:0 0 12px">${esc(notif.notifications[0].title)} — ${esc(notif.notifications[0].detail)}</p>
      <button class="secondary" data-goto="notificacoes">Ver notificações</button></div>` : ""}
    <div class="quick">
      ${role === "empresa"
        ? `<button data-goto="publicar"><strong>➕ Publicar vaga</strong><span>Anuncie um serviço em minutos.</span></button>
           <button data-goto="candidaturas"><strong>📥 Candidaturas</strong><span>Aceite um freelancer para iniciar o contrato.</span></button>`
        : `<button data-goto="vagas"><strong>💼 Ver vagas</strong><span>Encontre serviços abertos para você.</span></button>
           <button data-goto="contratos"><strong>📷 Fazer check-in</strong><span>Use o código MF- da empresa na chegada.</span></button>`}
      <button data-goto="pagamentos"><strong>💰 Financeiro</strong><span>Valores retidos e liberados (simulados).</span></button>
      <button data-goto="perfil"><strong>👤 Meu perfil</strong><span>Conta, documento mascarado e reputação.</span></button>
    </div>
    <div class="card"><h3>Como funciona</h3><ol class="muted" style="line-height:1.8">
      <li>Empresa cria a vaga e confirma o <strong>pagamento simulado</strong> de diária + taxa de 10% (só dela) para publicar; o total fica retido em escrow simulado. Cancelar antes de pagar = sem cobrança; vaga publicada e não preenchida: cancelar = <strong>estorno de 100%</strong>.</li>
      <li>Freelancer se candidata; ao aceitar, a taxa é capturada e o contrato começa aguardando check-in.</li>
      <li>Na chegada, a empresa mostra o <strong>QR de check-in</strong> e o freelancer escaneia para iniciar.</li>
      <li>Freelancer marca concluído; a empresa confirma ou contesta em <strong>48h</strong> (sem resposta, libera automático). Diária integral vai ao freelancer (Pix simulado) e os dois se avaliam.</li></ol></div>
    ${rulesHtml}`;
  panel.querySelectorAll("[data-goto]").forEach((b) => b.onclick = () => { tab = b.dataset.goto; render(); window.scrollTo({ top: 0 }); });
}

async function panelVagas(panel, role) {
  const { jobs } = await api(role === "empresa" ? "/api/jobs?mine=1" : "/api/jobs");
  const visible = jobs;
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
  <p class="muted small">${breakdown(j.dailyCents ?? j.budgetCents, j.feeCents, j.totalCents)}${j.creditAppliedCents ? `<br/>Crédito aplicado: <strong>${money(j.creditAppliedCents)}</strong> · cobrado (simulado): <strong>${money(j.chargedCents)}</strong>` : ""}</p>
  <div class="row spread"><span class="price">${money(j.dailyCents ?? j.budgetCents)} <span class="muted small">diária integral</span></span>
  ${role === "freelancer" ? `<span class="row"><button data-apply="${j.id}">Candidatar-se</button>
    <button class="secondary" data-msg="${j.companyId}" data-name="${esc(j.companyName)}">Mensagem</button></span>` : ""}
  ${role === "empresa" && j.status === "aguardando_pagamento" ? `<span class="row"><button data-pay-job="${j.id}">Pagar agora (simulado)</button>
    <button class="secondary" data-cancel-job="${j.id}">Cancelar sem cobrança</button></span>` : ""}
  ${role === "empresa" && j.status === "aberta" ? `<button class="secondary" data-cancel-job="${j.id}">Cancelar vaga (estorno de 100%)</button>` : ""}</div>
  ${role === "empresa" && j.status === "aguardando_pagamento" ? `<p class="muted small">🧾 Ainda não publicada: confirme o pagamento simulado de <strong>${money(j.chargedCents)}</strong> para ela ficar visível. Nada foi cobrado ainda.</p>` : ""}
  ${role === "empresa" && j.payment && j.status !== "aguardando_pagamento" ? `<p class="muted small">${j.payment.status === "cancelado_sem_cobranca" ? "Cancelada antes do pagamento: nenhuma cobrança foi feita." : `Escrow (simulado): ${esc(statusLabel(j.payment.status))}${j.payment.refundedCents ? ` · estornado ${money(j.payment.refundedCents)}` : ""}`}</p>` : ""}</article>`;
function bindJobButtons(panel) {
  panel.querySelectorAll("[data-pay-job]").forEach((b) => b.onclick = async () => {
    try {
      const { jobs } = await api("/api/jobs?mine=1");
      const job = jobs.find((j) => j.id === b.dataset.payJob);
      if (!job) return toast("Vaga não encontrada.");
      panelPagamento(panel, job);
      window.scrollTo({ top: 0 });
    } catch (e) { toast(e.message); }
  });
  panel.querySelectorAll("[data-cancel-job]").forEach((b) => b.onclick = async () => {
    try {
      const { jobs } = await api("/api/jobs?mine=1").catch(() => ({ jobs: [] }));
      const job = jobs.find((j) => j.id === b.dataset.cancelJob);
      const awaiting = job?.status === "aguardando_pagamento";
      if (!confirm(awaiting
        ? "Cancelar esta vaga antes do pagamento? Nenhuma cobrança foi feita e o crédito reservado (se houver) é restaurado."
        : "Cancelar esta vaga? Você recebe estorno de 100% (diária + taxa, simulado) e as candidaturas são encerradas.")) return;
      await post(`/api/jobs/${b.dataset.cancelJob}/cancel`);
      toast(awaiting ? "Vaga cancelada sem cobrança. Crédito reservado restaurado." : "Vaga cancelada e estorno de 100% realizado (simulado).");
      render();
    } catch (e) { toast(e.message); }
  });
  panel.querySelectorAll("[data-apply]").forEach((b) => b.onclick = async () => {
    try { await post(`/api/jobs/${b.dataset.apply}/apply`, { message: "Olá! Tenho interesse e disponibilidade para este serviço." }); toast("Candidatura enviada!"); }
    catch (e) { toast(e.message); }
  });
  panel.querySelectorAll("[data-msg]").forEach((b) => b.onclick = () => {
    localStorage.setItem("msgTo", JSON.stringify({ id: b.dataset.msg, name: b.dataset.name }));
    tab = "mensagens"; render();
  });
}

async function panelPublicar(panel) {
  const finance = await api("/api/finance").catch(() => null);
  const credit = finance?.totals?.creditBalanceCents || 0;
  panel.innerHTML = `<div class="card" style="max-width:640px"><h2>Anunciar vaga</h2>
    <p class="muted">Você paga a diária + <strong>taxa de 10%</strong> do Meu Free. O freelancer recebe a diária integral.
    Ao continuar, você confirma o <strong>pagamento simulado</strong> e só então a vaga é publicada, com o total retido
    (escrow simulado). Se a vaga não for preenchida, cancele e receba <strong>estorno de 100%</strong>.</p>
    ${credit ? `<p class="badge teal">🎟️ Crédito disponível: ${money(credit)} — será abatido automaticamente desta vaga.</p>` : ""}
    <label for="jTitle">Título</label><input id="jTitle" placeholder="Ex.: Instalação de ar-condicionado" />
    <label for="jCategory">Categoria</label><input id="jCategory" placeholder="Ex.: Manutenção" />
    <label for="jLocation">Local</label><input id="jLocation" placeholder="Ex.: São Paulo/SP — presencial" />
    <label for="jBudget">Diária do freelancer (R$)</label><input id="jBudget" type="number" min="1" step="0.01" placeholder="100,00" />
    <p id="feeBreakdown" class="muted" aria-live="polite">Informe a diária para ver a quebra: diária + taxa de 10% = total retido.</p>
    <label for="jDesc">Descrição</label><textarea id="jDesc" placeholder="Escopo, prazo e requisitos. Lembrete: check-in por QR na chegada."></textarea>
    <button id="publishBtn" style="margin-top:16px">Continuar para o pagamento simulado</button></div>`;
  const updateBreakdown = () => {
    const daily = Math.round(Number(document.getElementById("jBudget").value) * 100);
    const el = document.getElementById("feeBreakdown");
    if (!daily || daily <= 0) { el.textContent = "Informe a diária para ver a quebra: diária + taxa de 10% = total retido."; return; }
    const fee = feeOf(daily), total = daily + fee, applied = Math.min(credit, total);
    el.innerHTML = `${breakdown(daily, fee, total)}${applied ? `<br/>Crédito aplicado: <strong>${money(applied)}</strong> · você paga agora (simulado): <strong>${money(total - applied)}</strong>` : ""}`;
  };
  document.getElementById("jBudget").addEventListener("input", updateBreakdown);
  document.getElementById("publishBtn").onclick = async () => {
    try {
      const { job } = await post("/api/jobs", {
        title: jTitle.value, category: jCategory.value, location: jLocation.value,
        description: jDesc.value, budgetCents: Math.round(Number(jBudget.value) * 100),
      });
      // A vaga nasce aguardando pagamento: nada é cobrado/publicado ainda.
      panelPagamento(panel, job);
      window.scrollTo({ top: 0 });
    } catch (e) { toast(e.message); }
  };
}

/* Etapa de pagamento simulado: a vaga só é publicada após confirmar aqui.
   Código Pix FICTÍCIO (SIMULADO-…), nunca um payload Pix real válido. */
function panelPagamento(panel, job) {
  const daily = job.dailyCents ?? job.budgetCents;
  const fee = job.feeCents ?? feeOf(daily);
  const total = job.totalCents ?? daily + fee;
  const creditApplied = job.creditAppliedCents || 0;
  const charged = job.chargedCents ?? total - creditApplied;
  const code = job.simulatedPixCode || job.payment?.simulatedPixCode || "SIMULADO-MEU-FREE";
  panel.innerHTML = `<div class="card paycard">
    <span class="badge warn">🧾 Pagamento simulado — nenhum Pix real é feito ${DEMO ? "nesta demonstração" : "neste protótipo"}</span>
    <h2 style="margin-top:12px">Confirme o pagamento para publicar a vaga</h2>
    <p class="muted">“${esc(job.title)}” ainda <strong>não está visível</strong> para freelancers.
    ${charged > 0 ? "Confira os valores e confirme o pagamento simulado abaixo." : "Seu crédito cobre todo o total: é só confirmar a publicação, sem cobrança."}</p>
    <dl class="kv paykv">
      <dt>Diária do freelancer (integral)</dt><dd>${money(daily)}</dd>
      <dt>Taxa Meu Free (10%, só da empresa)</dt><dd>${money(fee)}</dd>
      ${creditApplied ? `<dt>Crédito aplicado</dt><dd>− ${money(creditApplied)}</dd>` : ""}
      <dt>Total a pagar (simulado)</dt><dd class="paytotal">${money(charged)}</dd>
    </dl>
    ${charged > 0 ? `<div class="fakqr" role="img" aria-label="QR code Pix simulado de demonstração"><span>QR Pix<br/>SIMULADO</span></div>
    <p class="muted small" style="text-align:center">Código Pix simulado (fictício, não pague de verdade):<br/><code>${esc(code)}</code></p>` : ""}
    <p class="muted small">Ao confirmar, o total de ${money(total)} fica retido em escrow simulado e a vaga é publicada.
    Se cancelar agora, <strong>nenhuma cobrança é feita</strong>${creditApplied ? " e o crédito reservado é restaurado" : ""}.
    Em produção, esta etapa seria um Pix real via PSP licenciado, confirmado por webhook.</p>
    <div class="row" style="margin-top:16px">
      <button id="confirmPayBtn" style="flex:1">${charged > 0 ? `Confirmar pagamento simulado de ${money(charged)}` : "Confirmar publicação (crédito cobre tudo)"}</button>
      <button class="secondary" id="cancelPayBtn">Cancelar sem cobrança</button>
    </div></div>`;
  document.getElementById("confirmPayBtn").onclick = async () => {
    try {
      await post(`/api/jobs/${job.id}/pay-simulated`);
      toast("Pagamento simulado confirmado! Vaga publicada e total retido (simulado).");
      tab = "vagas"; render(); window.scrollTo({ top: 0 });
    } catch (e) { toast(e.message); }
  };
  document.getElementById("cancelPayBtn").onclick = async () => {
    if (!confirm("Cancelar a vaga antes do pagamento? Nenhuma cobrança foi feita e o crédito reservado (se houver) é restaurado.")) return;
    try {
      await post(`/api/jobs/${job.id}/cancel`);
      toast("Vaga cancelada sem cobrança. Crédito reservado restaurado.");
      tab = "vagas"; render(); window.scrollTo({ top: 0 });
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
    try { await post(`/api/applications/${b.dataset.accept}/accept`); toast("Contrato criado! A taxa foi capturada e a diária segue retida (simulado). Gere o QR em Contratos."); tab = "contratos"; render(); }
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
    ${c.payment ? `<p class="muted small">${breakdown(c.payment.dailyCents ?? c.payment.amountCents, c.payment.feeCents, c.payment.totalCents)}<br/>
      Escrow (simulado): <strong>${esc(statusLabel(c.payment.status))}</strong>${c.payment.creditAppliedCents ? ` · crédito aplicado ${money(c.payment.creditAppliedCents)}` : ""}${c.payment.refundedCents ? ` · estornado ${money(c.payment.refundedCents)}` : ""}${c.payment.creditGeneratedCents ? ` · crédito gerado ${money(c.payment.creditGeneratedCents)}` : ""}${c.payment.releasedCents ? ` · diária liberada ${money(c.payment.releasedCents)}` : ""}</p>` : ""}
    ${c.checkinAt ? `<p class="muted">Check-in: ${new Date(c.checkinAt).toLocaleString("pt-BR")}</p>` : ""}
    ${c.status === "aguardando_confirmacao" ? `<p class="badge warn">⏳ ${role === "empresa" ? "Confirme ou conteste" : "Empresa confirma ou contesta"} até ${new Date(c.confirmDeadlineAt).toLocaleString("pt-BR")} — sem resposta, a diária é liberada automaticamente (simulado).</p>` : ""}
    ${c.status === "em_disputa" && c.dispute ? `<div class="msg"><strong>Contestação da empresa:</strong> ${esc(c.dispute.reason)}
      ${c.dispute.response ? `<br/><strong>Resposta do freelancer:</strong> ${esc(c.dispute.response)}` : "<br/><span class=\"muted\">Aguardando resposta do freelancer.</span>"}
      <br/><span class="muted small">Pagamento congelado. Saídas: empresa retira a contestação (libera a diária) ou freelancer aceita o estorno (diária volta, taxa vira crédito).</span></div>` : ""}
    ${c.status === "cancelado" ? `<p class="muted">Cancelado antes do check-in${c.cancelReason ? `: ${esc(c.cancelReason)}` : ""}. Diária estornada e taxa em crédito (simulado).</p>` : ""}
    ${c.status === "falta_registrada" ? `<p class="muted">Falta registrada. Diária estornada e taxa em crédito (simulado).</p>` : ""}
    ${role === "empresa" && c.status === "aguardando_confirmacao" ? `<label for="dispute-${c.id}">Motivo da contestação (se for contestar)</label>
      <textarea id="dispute-${c.id}" maxlength="1000" placeholder="Ex.: serviço incompleto, faltou testar os pontos de rede."></textarea>` : ""}
    ${role === "freelancer" && c.status === "em_disputa" ? `<label for="dispute-resp-${c.id}">Sua resposta à contestação</label>
      <textarea id="dispute-resp-${c.id}" maxlength="1000" placeholder="Explique sua versão com fatos."></textarea>` : ""}
    <div class="row" style="margin-top:10px">
      ${role === "empresa" && c.status === "aguardando_checkin" ? `<button data-qr="${c.id}">Gerar QR de check-in</button>
        <button class="secondary" data-noshow="${c.id}">Registrar falta do freelancer</button>` : ""}
      ${c.status === "aguardando_checkin" ? `<button class="secondary" data-cancel-contract="${c.id}">Cancelar contrato</button>` : ""}
      ${role === "freelancer" && c.status === "em_execucao" ? `<button data-checkout="${c.id}">Marcar serviço como concluído</button>` : ""}
      ${role === "empresa" && c.status === "em_execucao" ? `<button data-complete="${c.id}">Confirmar conclusão e liberar diária</button>` : ""}
      ${role === "empresa" && c.status === "aguardando_confirmacao" ? `<button data-complete="${c.id}">Confirmar e liberar diária integral</button>
        <button class="secondary" data-dispute="${c.id}">Contestar (congelar pagamento)</button>` : ""}
      ${role === "empresa" && c.status === "em_disputa" ? `<button data-dispute-withdraw="${c.id}">Retirar contestação e liberar</button>` : ""}
      ${role === "freelancer" && c.status === "em_disputa" ? `<button data-dispute-respond="${c.id}">Responder contestação</button>
        <button class="secondary" data-dispute-refund="${c.id}">Aceitar estorno</button>` : ""}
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
  const contractAction = (selector, path, confirmText, successText, bodyFn) =>
    panel.querySelectorAll(selector).forEach((b) => b.onclick = async () => {
      if (confirmText && !confirm(confirmText)) return;
      try {
        const id = b.dataset[Object.keys(b.dataset)[0]];
        await post(`/api/contracts/${id}/${path}`, bodyFn ? bodyFn(id) : {});
        toast(successText); render();
      } catch (e) { toast(e.message); }
    });
  contractAction("[data-complete]", "complete", null, "Diária integral liberada ao freelancer (Pix simulado) e taxa capturada.");
  contractAction("[data-checkout]", "checkout", null, "Serviço marcado como concluído. A empresa tem 48h para confirmar ou contestar.");
  contractAction("[data-cancel-contract]", "cancel",
    "Cancelar o contrato antes do check-in? A diária é estornada 100% para a empresa e a taxa vira crédito (simulado).",
    "Contrato cancelado: diária estornada e taxa em crédito (simulado).");
  contractAction("[data-noshow]", "no-show",
    "Registrar falta do freelancer? A diária é estornada, a taxa vira crédito e a falta fica no histórico dele.",
    "Falta registrada: diária estornada e taxa em crédito (simulado).");
  contractAction("[data-dispute]", "dispute",
    "Contestar a conclusão? O pagamento fica congelado até retirar a contestação ou o freelancer aceitar o estorno.",
    "Contestação aberta e pagamento congelado (simulado).",
    (id) => ({ reason: document.getElementById(`dispute-${id}`).value }));
  contractAction("[data-dispute-respond]", "dispute/respond", null, "Resposta enviada à empresa.",
    (id) => ({ response: document.getElementById(`dispute-resp-${id}`).value }));
  contractAction("[data-dispute-withdraw]", "dispute/withdraw",
    "Retirar a contestação e liberar a diária integral ao freelancer (Pix simulado)?",
    "Contestação retirada e diária liberada (simulado).");
  contractAction("[data-dispute-refund]", "dispute/accept-refund",
    "Aceitar o estorno? A diária volta para a empresa e a taxa vira crédito dela (simulado).",
    "Estorno aceito: diária devolvida e taxa em crédito (simulado).");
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
  <p class="muted">Taxa de 10% paga só pela empresa; o freelancer recebe a diária integral. Valores calculados dos contratos, sem dinheiro real.</p>
  <div class="stats">
    <div class="card stat"><span class="muted">🔒 Retido em escrow (diária + taxa)</span><b>${money(totals.heldCents)}</b><span class="muted small">${totals.heldCount} pagamento(s) aguardando conclusão</span></div>
    ${totals.pendingPaymentCount ? `<div class="card stat"><span class="muted">🧾 Aguardando pagamento simulado</span><b>${money(totals.pendingPaymentCents || 0)}</b><span class="muted small">${totals.pendingPaymentCount} vaga(s) ainda não publicada(s) — não conta como retido</span></div>` : ""}
    <div class="card stat"><span class="muted">✅ Diária liberada ao freelancer</span><b>${money(totals.releasedCents)}</b><span class="muted small">${totals.releasedCount} serviço(s) concluído(s) · Pix simulado</span></div>
    <div class="card stat"><span class="muted">🏷️ Taxa capturada (10%)</span><b>${money(totals.feeCapturedCents || 0)}</b><span class="muted small">paga pela empresa, sem reduzir a diária</span></div>
    <div class="card stat"><span class="muted">↩️ Estornado à empresa</span><b>${money(totals.refundedCents || 0)}</b><span class="muted small">${totals.refundedCount || 0} estorno(s)</span></div>
    ${role === "empresa" ? `<div class="card stat"><span class="muted">🎟️ Crédito disponível</span><b>${money(totals.creditBalanceCents || 0)}</b><span class="muted small">abate automaticamente a próxima vaga</span></div>` : ""}
    <div class="card stat"><span class="muted">🧾 Total movimentado</span><b>${money(totals.movedCents)}</b><span class="muted small">${totals.count} registro(s) ${DEMO ? "nesta demonstração" : "neste protótipo"}</span></div>
  </div>
  <div class="grid">${payments.map((p) => `<article class="card hover">
    <span class="badge ${p.status.startsWith("liberado") ? "ok" : p.status === "cancelado_sem_cobranca" ? "bad" : "warn"}">${esc(statusLabel(p.status))}</span>
    <h3 style="margin-top:10px">${esc(p.jobTitle || "Serviço")}</h3>
    <p class="muted">${role === "empresa" ? `Para: ${esc(p.freelancerName || "")}` : `De: ${esc(p.companyName || "")}`}</p>
    <span class="price">${money(p.dailyCents ?? p.amountCents)} <span class="muted small">diária integral</span></span>
    <p class="muted small">${breakdown(p.dailyCents ?? p.amountCents, p.feeCents, p.totalCents)}${p.creditAppliedCents ? `<br/>Crédito aplicado: ${money(p.creditAppliedCents)} · cobrado (simulado): ${money(p.chargedCents)}` : ""}${p.refundedCents ? `<br/>Estornado: ${money(p.refundedCents)}` : ""}${p.creditGeneratedCents ? `<br/>Crédito gerado: ${money(p.creditGeneratedCents)}` : ""}${p.feeCapturedCents ? `<br/>Taxa capturada: ${money(p.feeCapturedCents)}` : ""}</p>
    <p class="muted">${p.status === "aguardando_pagamento_simulado" ? `Aguardando o pagamento simulado de ${money(p.chargedCents)} para publicar a vaga — nada foi cobrado nem retido ainda.`
      : p.status === "cancelado_sem_cobranca" ? "Cancelado antes do pagamento: nenhuma cobrança foi feita e o crédito reservado foi restaurado."
      : p.releasedAt ? `Diária liberada em ${new Date(p.releasedAt).toLocaleString("pt-BR")}${p.autoReleased ? " (automática, após 48h)" : ""}` : p.refundedAt ? `Estornado em ${new Date(p.refundedAt).toLocaleString("pt-BR")}` : "Retido até a conclusão do serviço."}</p>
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
        <dt>Retido em escrow</dt><dd>${money(stats.heldCents)} <span class="muted small">(diária + taxa, simulado)</span></dd>
        <dt>Diária liberada</dt><dd>${money(stats.releasedCents)} <span class="muted small">(simulado)</span></dd>
        ${role === "empresa" ? `<dt>Crédito disponível</dt><dd>${money(stats.creditBalanceCents || 0)} <span class="muted small">abate a próxima vaga</span></dd>` : ""}
        ${role === "freelancer" ? `<dt>Faltas registradas</dt><dd>${stats.noShows || 0}</dd>` : ""}
      </dl>
      <div class="row"><button class="secondary" data-goto="pagamentos">Ver financeiro</button>
      <button class="secondary" data-goto="avaliacoes">Ver avaliações</button>
      <button class="secondary" data-goto="regras">Regras e taxa</button></div></div>
    <div class="card"><h3>🔒 Segurança da conta</h3>
      <ul class="clean muted">
        <li>${role === "empresa" ? "Empresa somente com CNPJ" : "Freelancer com CPF ou CNPJ"} — dígitos verificadores validados no cadastro.</li>
        <li>Check-in com código MF- de uso único, válido por 5 minutos.</li>
        <li>Pagamento simulado antes de publicar: diária + taxa de 10% (só da empresa) retidas em escrow simulado; diária integral ao freelancer.</li>
        <li>Vaga não preenchida: estorno de 100%. Confirmação em até 48h ou liberação automática.</li>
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

