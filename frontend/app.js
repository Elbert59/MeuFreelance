// Frontend (SPA sem framework para o MVP) — consome a API separada em /backend.
// Em produção: migrar para React/Next ou Vue/Nuxt mantendo o mesmo contrato de API,
// token em cookie httpOnly+Secure+SameSite (em vez de localStorage) e CSP restritiva.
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
    ? `<span class="muted">${esc(session.user.name)} · ${session.user.role === "empresa" ? "Empresa" : "Freelancer"}</span>
       <button class="ghost" id="logoutBtn">Sair</button>`
    : `<span class="muted">Protótipo para testes</span>`;
  document.getElementById("logoutBtn")?.addEventListener("click", () => {
    stopCamera(); session = null; localStorage.removeItem("session"); localStorage.removeItem("msgTo"); tab = "inicio"; render();
  });
}

/* ---------------- Landing + login/cadastro ---------------- */
function viewAuth() {
  app.innerHTML = `
  <section class="hero">
    <div>
      <span class="badge">Pagamento retido até a entrega · Check-in por QR</span>
      <h1>Contrate freelancers com segurança, do anúncio ao pagamento.</h1>
      <p class="muted">A empresa publica a vaga, conversa com candidatos e o valor fica retido (escrow simulado).
      Na chegada, o freelancer escaneia um <strong>QR code de uso único, válido por 5 minutos</strong>,
      vinculado ao contrato dele — isso reduz fraude de presença e de identidade.</p>
      <div class="card">
        <h3>Ideias de segurança já aplicadas neste protótipo</h3>
        <ul class="clean muted">
          <li>Empresa só com CNPJ; freelancer com CPF ou CNPJ (dígitos verificadores validados).</li>
          <li>Senhas com hash scrypt + salt; token assinado com expiração; rate-limit no login.</li>
          <li>QR assinado, de uso único (anti-replay) e vinculado ao freelancer contratado.</li>
          <li>Documento mascarado para outros usuários; trilha de auditoria das ações críticas.</li>
          <li>Produção: KYC, 2FA, Pix via PSP licenciado, geolocalização opcional no check-in e LGPD.</li>
        </ul>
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
        <label>Nome completo ou razão social</label><input id="fName" autocomplete="name" />
        <label>${authRole === "empresa" ? "CNPJ" : "CPF ou CNPJ"}</label>
        <input id="fDoc" inputmode="numeric" placeholder="${authRole === "empresa" ? "00.000.000/0001-00" : "000.000.000-00 ou CNPJ"}" />` : ""}
      <label>E-mail</label><input id="fEmail" type="email" autocomplete="email" />
      <label>Senha</label><input id="fPassword" type="password" autocomplete="${authMode === "login" ? "current-password" : "new-password"}" />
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
  empresa: [["inicio", "Visão geral"], ["vagas", "Minhas vagas"], ["publicar", "Publicar vaga"], ["candidaturas", "Candidaturas"], ["contratos", "Contratos e QR"], ["pagamentos", "Pagamentos"], ["mensagens", "Mensagens"]],
  freelancer: [["inicio", "Visão geral"], ["vagas", "Vagas disponíveis"], ["candidaturas", "Minhas candidaturas"], ["contratos", "Contratos e check-in"], ["pagamentos", "Recebimentos"], ["mensagens", "Mensagens"]],
};
async function viewDashboard() {
  const role = session.user.role;
  app.innerHTML = `<h1 style="font-size:30px">${role === "empresa" ? "Dashboard da empresa" : "Área do freelancer"}</h1>
    <p class="muted">${esc(session.user.name)} · documento ${esc(session.user.documentMasked || "")}</p>
    <div class="tabs">${TABS[role].map(([id, label]) => `<button data-tab="${id}" class="${tab === id ? "active" : ""}">${label}</button>`).join("")}</div>
    <section id="panel"><p class="muted">Carregando…</p></section>`;
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); });
  const panel = document.getElementById("panel");
  try {
    if (tab === "inicio") return panelInicio(panel, role);
    if (tab === "vagas") return panelVagas(panel, role);
    if (tab === "publicar") return panelPublicar(panel);
    if (tab === "candidaturas") return panelCandidaturas(panel, role);
    if (tab === "contratos") return panelContratos(panel, role);
    if (tab === "pagamentos") return panelPagamentos(panel, role);
    if (tab === "mensagens") return panelMensagens(panel);
  } catch (e) { panel.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}

async function panelInicio(panel, role) {
  const d = await api("/api/dashboard");
  panel.innerHTML = `<div class="stats">
    <div class="card stat"><span class="muted">${role === "empresa" ? "Vagas abertas" : "Vagas disponíveis"}</span><b>${d.openJobs}</b></div>
    <div class="card stat"><span class="muted">Candidaturas</span><b>${d.applications}</b></div>
    <div class="card stat"><span class="muted">Contratos ativos</span><b>${d.activeContracts}</b></div>
    <div class="card stat"><span class="muted">Retido em escrow (simulado)</span><b>${money(d.paymentsHeldCents)}</b></div>
    <div class="card stat"><span class="muted">Mensagens não lidas</span><b>${d.messages}</b></div></div>
    <div class="card"><h3>Como funciona</h3><ol class="muted" style="line-height:1.8">
      <li>Empresa publica a vaga e o freelancer se candidata.</li>
      <li>Ao aceitar, o valor fica <strong>retido</strong> (escrow) — ninguém recebe antes da entrega.</li>
      <li>Na chegada, a empresa mostra o <strong>QR de check-in</strong> e o freelancer escaneia para iniciar.</li>
      <li>Ao concluir, a empresa confirma e o pagamento é liberado.</li></ol></div>`;
}

async function panelVagas(panel, role) {
  const { jobs } = await api("/api/jobs");
  const visible = role === "empresa" ? jobs.filter((j) => j.companyId === session.user.id) : jobs;
  panel.innerHTML = `
    ${role === "freelancer" ? `<div class="row" style="margin-bottom:14px"><input id="search" placeholder="Buscar por título, categoria ou cidade…" style="flex:1" /></div>` : ""}
    <div class="grid" id="jobGrid">${visible.map((j) => jobCard(j, role)).join("") || `<div class="card muted">Nenhuma vaga por aqui ainda.</div>`}</div>`;
  bindJobButtons(panel);
  document.getElementById("search")?.addEventListener("input", async (e) => {
    const { jobs: found } = await api(`/api/jobs?q=${encodeURIComponent(e.target.value)}`);
    document.getElementById("jobGrid").innerHTML = found.map((j) => jobCard(j, role)).join("") || `<div class="card muted">Nada encontrado.</div>`;
    bindJobButtons(panel);
  });
}
const jobCard = (j, role) => `<article class="card">
  <span class="badge">${esc(j.category)}</span> <span class="badge ok">${esc(j.status)}</span>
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
    <label>Título</label><input id="jTitle" placeholder="Ex.: Instalação de ar-condicionado" />
    <label>Categoria</label><input id="jCategory" placeholder="Ex.: Manutenção" />
    <label>Local</label><input id="jLocation" placeholder="Ex.: São Paulo/SP — presencial" />
    <label>Valor do serviço (R$)</label><input id="jBudget" type="number" min="1" step="0.01" placeholder="500,00" />
    <label>Descrição</label><textarea id="jDesc" placeholder="Escopo, prazo e requisitos. Lembrete: check-in por QR na chegada."></textarea>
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
    <span class="badge ${a.status === "aceita" ? "ok" : "warn"}">${esc(a.status)}</span>
    <h3 style="margin-top:10px">${esc(a.jobTitle || "Vaga")}</h3>
    <p class="muted">${role === "empresa" ? `Candidato: ${esc(a.freelancerName || "")}` : `Empresa: ${esc(a.companyName || "")}`}</p>
    <p>${esc(a.message || "")}</p>
    ${role === "empresa" && a.status === "pendente" ? `<div class="row">
      <button data-accept="${a.id}">Aceitar e reter pagamento</button>
      <button class="secondary" data-msg="${a.freelancerId}" data-name="${esc(a.freelancerName || "")}">Mensagem</button></div>` : ""}
  </article>`).join("") || `<div class="card muted">Nenhuma candidatura ainda.</div>`}</div>`;
  panel.querySelectorAll("[data-accept]").forEach((b) => b.onclick = async () => {
    try { await post(`/api/applications/${b.dataset.accept}/accept`); toast("Contrato criado e pagamento retido (simulado). Gere o QR em Contratos."); tab = "contratos"; render(); }
    catch (e) { toast(e.message); }
  });
  bindJobButtons(panel);
}

async function panelContratos(panel, role) {
  const { contracts } = await api("/api/contracts");
  panel.innerHTML = `<div class="grid">${contracts.map((c) => `<article class="card" id="ctr-${c.id}">
    <span class="badge ${c.status === "concluido" ? "ok" : "warn"}">${esc(c.status.replaceAll("_", " "))}</span>
    <h3 style="margin-top:10px">${esc(c.jobTitle || "Serviço")}</h3>
    <p class="muted">${esc(c.companyName || "")} × ${esc(c.freelancerName || "")}</p>
    <p>Pagamento: <strong>${c.payment ? money(c.payment.amountCents) : "—"}</strong>
       <span class="muted">(${esc(c.payment?.status.replaceAll("_", " ") || "")})</span></p>
    ${c.checkinAt ? `<p class="muted">Check-in: ${new Date(c.checkinAt).toLocaleString("pt-BR")}</p>` : ""}
    <div class="row">
      ${role === "empresa" && c.status === "aguardando_checkin" ? `<button data-qr="${c.id}">Gerar QR de check-in</button>` : ""}
      ${role === "empresa" && c.status === "em_execucao" ? `<button data-complete="${c.id}">Concluir e liberar pagamento</button>` : ""}
    </div><div class="qrbox" id="qr-${c.id}"></div></article>`).join("")
    || `<div class="card muted">Nenhum contrato ainda. ${role === "empresa" ? "Aceite uma candidatura para criar o primeiro." : "Candidate-se a uma vaga para começar."}</div>`}</div>
    ${role === "freelancer" ? `<div class="card" style="margin-top:18px;max-width:640px"><h3>Check-in por QR code</h3>
      <p class="muted">Na empresa, escaneie o QR exibido por ela. Neste protótipo web, cole o código do QR
      (ou use a câmera, se o navegador suportar leitura de código de barras).</p>
      <label>Código do QR</label><textarea id="checkinToken" placeholder="Cole aqui o token do QR…"></textarea>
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
  const { payments } = await api("/api/payments");
  panel.innerHTML = `<div class="grid">${payments.map((p) => `<article class="card">
    <span class="badge ${p.status.startsWith("liberado") ? "ok" : "warn"}">${esc(p.status.replaceAll("_", " "))}</span>
    <h3 style="margin-top:10px">${esc(p.jobTitle || "Serviço")}</h3>
    <p class="muted">${role === "empresa" ? `Para: ${esc(p.freelancerName || "")}` : `De: ${esc(p.companyName || "")}`}</p>
    <span class="price">${money(p.amountCents)}</span>
    <p class="muted">${p.releasedAt ? `Liberado em ${new Date(p.releasedAt).toLocaleString("pt-BR")}` : "Retido até a conclusão do serviço."}</p>
  </article>`).join("") || `<div class="card muted">Nenhum pagamento ainda.</div>`}</div>
  <p class="muted">Valores simulados. Em produção, o dinheiro fica com um PSP licenciado (Pix/cartão com split), nunca na conta da plataforma sem autorização do Banco Central.</p>`;
}

async function panelMensagens(panel) {
  const { messages } = await api("/api/messages");
  const unreadIds = new Set(messages.filter((m) => m.toId === session.user.id && !m.readAt).map((m) => m.id));
  if (unreadIds.size) await post("/api/messages/read").catch(() => {});
  const targetRaw = readStored("msgTo");
  const target = targetRaw && typeof targetRaw.id === "string" && typeof targetRaw.name === "string" ? targetRaw : null;
  panel.innerHTML = `<div class="card" style="max-width:760px"><h2>Mensagens${unreadIds.size ? ` <span class="badge">${unreadIds.size} nova(s)</span>` : ""}</h2>
    ${messages.map((m) => `<div class="msg"><strong>${esc(m.fromName || "")}</strong>${unreadIds.has(m.id) ? ` <span class="badge teal">nova</span>` : ""}
      <span class="muted">· ${new Date(m.createdAt).toLocaleString("pt-BR")}</span><br/>${esc(m.body)}
      ${m.fromId !== session.user.id ? `<br/><button class="ghost" data-reply="${m.fromId}" data-name="${esc(m.fromName || "")}">Responder</button>` : ""}</div>`).join("")
      || `<p class="muted">Nenhuma mensagem ainda.</p>`}
    <hr style="border:0;border-top:1px solid var(--border);margin:18px 0" />
    <label>Enviar para ${target ? esc(target.name) : "…"}</label>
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
