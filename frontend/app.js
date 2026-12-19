// Meu Free — app interno (SPA sem framework). NÃO é a página oficial:
// a página pública de lançamento é frontend/launch.js. Este app fica atrás
// das flags de frontend/config.js, pronto para ligar ao backend depois, e
// roda em desenvolvimento (frontend/app.html, API local) e na demo de
// desenvolvimento em arquivo único (scripts/build-demo.mjs, mock local).
// Em produção: token em cookie httpOnly+Secure+SameSite (em vez de
// localStorage) e CSP restritiva com a origem da API.
const CONFIG = window.MEU_FREE_CONFIG || {};
const DEMO = window.__MEU_FREE_DEMO__ === true; // true só na demo de desenvolvimento
const app = document.getElementById("app");
const topNav = document.getElementById("topNav");
function readStored(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } }
function validSession(s) {
  return s && typeof s.token === "string" && s.user && typeof s.user.id === "string"
    && typeof s.user.name === "string" && ["empresa", "freelancer"].includes(s.user.role) ? s : null;
}
let session = validSession(readStored("session"));
// Toda chamada ao backend passa pelo cliente isolado (frontend/api-client.js).
// Na demo de desenvolvimento o mock intercepta fetch com caminho relativo.
const apiClient = window.MeuFreeApi.createClient({
  apiBaseUrl: DEMO ? "" : CONFIG.apiBaseUrl,
  allowRelative: DEMO,
  getToken: () => session?.token || null,
});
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
const authDraft = { name: "", document: "", email: "" }; // não perde o digitado ao trocar aba/tipo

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
  `Diária <strong>${money(dailyCents)}</strong> · taxa 10% <strong>${money(feeCents ?? feeOf(dailyCents))}</strong> · total <strong>${money(totalCents ?? dailyCents + feeOf(dailyCents))}</strong>`;
const rulesHtml = `<div class="card rules"><h3>Taxa, estorno e prazos</h3>
  <dl class="kv">
    <dt>Taxa</dt><dd><strong>Freelancer recebe 100% da diária.</strong> Taxa de 10% só da empresa, por cima: diária de R$ 100 → empresa paga R$ 110; freelancer recebe R$ 100.</dd>
    <dt>Publicar</dt><dd>Confirme o <strong>pagamento simulado</strong> para publicar. Cancelar antes: <strong>sem cobrança</strong>.</dd>
    <dt>Não preencheu</dt><dd>Cancelar a vaga aberta: <strong>estorno de 100%</strong>.</dd>
    <dt>Cancelou / faltou</dt><dd>Antes do check-in: diária estornada; taxa vira <strong>crédito</strong> na próxima vaga.</dd>
    <dt>Conclusão</dt><dd>Empresa confirma ou contesta em <strong>48h</strong>. Sem resposta, libera automático.</dd>
    <dt>Carteira</dt><dd>Saldo disponível pode ser sacado (simulado). Crédito de taxa só abate vagas.</dd>
  </dl>
  <p class="muted small">Protótipo: nenhum Pix real. Em produção, PSP licenciado faz o split diária/taxa.</p></div>`;

// Contrato de prestação de serviço: aceite explícito dos dois lados, com
// registro de versão/data no servidor/demo. v2 = só apresentação.
const SERVICE_CONTRACT_VERSION = "v2";
const SERVICE_CONTRACT_CLAUSES = [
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
let visibleJobs = new Map(); // vagas da tela atual (dados p/ o contrato)
function serviceContractSummaryHtml(job, role) {
  const daily = job.dailyCents ?? job.budgetCents;
  const fee = job.feeCents ?? feeOf(daily);
  return `<dl class="kv contract-kv">
    <dt>Empresa</dt><dd>${esc(job.companyName || session?.user?.name || "Empresa")}</dd>
    <dt>Serviço</dt><dd>${esc(job.title || "")}${job.category ? ` · ${esc(job.category)}` : ""}</dd>
    <dt>Local</dt><dd>${esc(job.location || "")}</dd>
    <dt>Diária do freelancer</dt><dd>${money(daily)} (100% para ele)</dd>
    <dt>Taxa Meu Free</dt><dd>${money(fee)} (10%, só da empresa)</dd>
    <dt>Total da empresa</dt><dd>${money(job.totalCents ?? daily + fee)}</dd>
  </dl>`;
}
const serviceContractClausesHtml = (clauses = SERVICE_CONTRACT_CLAUSES) =>
  `<ol class="contract-clauses">${clauses.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>`;
// Consulta: se as partes aceitaram versões diferentes, mostra cada uma.
const serviceContractVersionsHtml = (sc) => {
  const versions = Array.isArray(sc.versions) && sc.versions.length
    ? sc.versions : [{ version: sc.version, clauses: sc.clauses }];
  if (versions.length === 1) return serviceContractClausesHtml(versions[0].clauses);
  return versions.map((v) =>
    `<h3>Versão ${esc(v.version)}</h3>${serviceContractClausesHtml(v.clauses)}`).join("");
};
function openModal(html, labelledBy) {
  document.querySelector(".modal-backdrop")?.remove();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="${labelledBy}">${html}</div>`;
  document.body.appendChild(backdrop);
  return backdrop;
}
// Aceite: checkbox NÃO pré-marcado; Esc/clique fora/Voltar fecham sem aceitar
// e sem perder o preenchido (o formulário continua atrás do modal).
function openServiceContractAccept(job, role, trigger, onAccept) {
  const backdrop = openModal(`
    <h2 id="svcTitle">Contrato de prestação de serviço</h2>
    <p class="muted small">Versão ${SERVICE_CONTRACT_VERSION} · leitura rápida, menos de 1 minuto.</p>
    ${serviceContractSummaryHtml(job, role)}
    <div class="contract-scroll" tabindex="0" aria-label="Cláusulas do contrato">
      ${serviceContractClausesHtml()}
    </div>
    <label class="reason-option contract-accept">
      <input type="checkbox" id="svcAccept" />
      <span>Li e aceito o contrato</span>
    </label>
    <div class="row modal-actions">
      <button class="secondary" id="svcCancel" type="button">Voltar</button>
      <button id="svcConfirm" type="button" disabled>${role === "empresa" ? "Aceitar e continuar" : "Aceitar e enviar candidatura"}</button>
    </div>`, "svcTitle");
  const close = () => { backdrop.remove(); document.removeEventListener("keydown", onKey); trigger?.focus(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector("#svcCancel").onclick = close;
  const checkbox = backdrop.querySelector("#svcAccept");
  const confirmBtn = backdrop.querySelector("#svcConfirm");
  checkbox.addEventListener("change", () => { confirmBtn.disabled = !checkbox.checked; });
  confirmBtn.onclick = async () => {
    if (!checkbox.checked) return;
    confirmBtn.disabled = true;
    try { await onAccept(); close(); }
    catch (e) { confirmBtn.disabled = false; toast(e.message); }
  };
  checkbox.focus();
}
// Consulta posterior: texto da versão aceita, dados da vaga e aceites.
async function openAcceptedServiceContract(jobId, trigger) {
  try {
    const { serviceContract: sc } = await api(`/api/jobs/${jobId}/service-contract`);
    const fmt = (iso) => iso ? new Date(iso).toLocaleString("pt-BR") : null;
    const line = (role, label) => {
      const a = sc.acceptances.find((x) => x.role === role && (role === "empresa" || true));
      const mine = sc.acceptances.filter((x) => x.role === role);
      if (!mine.length) return `<dt>${label}</dt><dd>${esc(sc.legacyNote)}</dd>`;
      return mine.map((x) => `<dt>${label}</dt><dd>${esc(x.name)} aceitou em ${fmt(x.acceptedAt)} · versão ${esc(x.version)} · registro ${esc(String(x.contentHash).slice(0, 12))}…</dd>`).join("");
    };
    const backdrop = openModal(`
      <h2 id="svcViewTitle">Contrato aceito</h2>
      <p class="muted small">${(sc.versions?.length > 1)
        ? `Versões aceitas: ${sc.versions.map((v) => esc(v.version)).join(" e ")}.`
        : `Versão ${esc(sc.version)}.`}</p>
      ${serviceContractSummaryHtml({ ...sc.snapshot, companyName: sc.snapshot.companyName }, session?.user?.role)}
      <dl class="kv contract-kv">${line("empresa", "Empresa")}${line("freelancer", "Freelancer")}</dl>
      <div class="contract-scroll" tabindex="0" aria-label="Cláusulas do contrato aceito">
        ${serviceContractVersionsHtml(sc)}
      </div>
      <div class="row modal-actions"><button id="svcClose" type="button">Fechar</button></div>`, "svcViewTitle");
    const close = () => { backdrop.remove(); document.removeEventListener("keydown", onKey); trigger?.focus(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelector("#svcClose").onclick = close;
    backdrop.querySelector("#svcClose").focus();
  } catch (e) { toast(e.message); }
}
function bindServiceContractButtons(panel) {
  panel.querySelectorAll("[data-service-contract]").forEach((b) =>
    b.onclick = () => openAcceptedServiceContract(b.dataset.serviceContract, b));
}

/* masks:start — funções puras de máscara/validação (testadas em backend/test/masks.test.js).
   O servidor continua sendo a autoridade; aqui é só UX: formatar enquanto digita
   e avisar cedo, sem travar a digitação. */
const onlyDigits = (v = "") => String(v).replace(/\D/g, "");
function formatCPF(v) {
  const d = onlyDigits(v).slice(0, 11);
  return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}
function formatCNPJ(v) {
  const d = onlyDigits(v).slice(0, 14);
  return d.replace(/(\d{2})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2").replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}
// Empresa: sempre CNPJ. Freelancer: CPF até 11 dígitos, CNPJ acima disso.
function formatDocument(v, role) {
  const d = onlyDigits(v);
  if (role === "empresa") return formatCNPJ(d);
  return d.length > 11 ? formatCNPJ(d) : formatCPF(d);
}
function isValidCPF(input) {
  const cpf = onlyDigits(input);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return (rest === 10 ? 0 : rest) === Number(cpf[len]);
  };
  return check(9) && check(10);
}
function isValidCNPJ(input) {
  const cnpj = onlyDigits(input);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len) => {
    let sum = 0, weight = len - 7;
    for (let i = 0; i < len; i++) { sum += Number(cnpj[i]) * weight--; if (weight < 2) weight = 9; }
    const rest = sum % 11;
    return (rest < 2 ? 0 : 11 - rest) === Number(cnpj[len]);
  };
  return calc(12) && calc(13);
}
// Mensagem curta de erro do documento ("" = válido). Espelha backend/src/validation.js.
function documentError(role, value) {
  const d = onlyDigits(value);
  if (!d) return role === "empresa" ? "Informe o CNPJ da empresa." : "Informe seu CPF ou CNPJ.";
  if (role === "empresa") {
    if (d.length === 11) return "Empresa só com CNPJ — esse número parece um CPF.";
    if (d.length < 14) return `CNPJ incompleto: ${d.length} de 14 dígitos.`;
    return isValidCNPJ(d) ? "" : "CNPJ inválido: confira os dígitos.";
  }
  if (d.length < 11) return `Documento incompleto: ${d.length} dígitos (CPF tem 11, CNPJ tem 14).`;
  if (d.length === 11) return isValidCPF(d) ? "" : "CPF inválido: confira os dígitos.";
  if (d.length < 14) return `CNPJ incompleto: ${d.length} de 14 dígitos.`;
  return isValidCNPJ(d) ? "" : "CNPJ inválido: confira os dígitos.";
}
// Moeda brasileira digitada em centavos: "150000" -> "1.500,00". Sem float.
function formatMoneyInput(v) {
  const d = onlyDigits(v).replace(/^0+(?=\d)/, "").slice(0, 12);
  if (!d) return "";
  const cents = d.padStart(3, "0");
  const intPart = cents.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${intPart},${cents.slice(-2)}`;
}
const parseMoneyToCents = (v) => {
  const d = onlyDigits(v).replace(/^0+(?=\d)/, "");
  return d ? Number(d.slice(0, 12)) : 0;
};
// Telefone BR progressivo: (11) 98765-4321 / (11) 3456-7890; aceita +55.
function formatPhoneBR(v) {
  let d = onlyDigits(v);
  const intl = d.startsWith("55") && d.length > 11;
  if (intl) d = d.slice(2);
  d = d.slice(0, 11);
  if (!d) return intl ? "+55 " : "";
  let out = d.length <= 2 ? `(${d}` : `(${d.slice(0, 2)}) ${d.slice(2)}`;
  const rest = d.slice(2);
  if (rest.length > 4) {
    const cut = rest.length > 8 ? 5 : 4;
    out = `(${d.slice(0, 2)}) ${rest.slice(0, cut)}-${rest.slice(cut)}`;
  }
  return (intl ? "+55 " : "") + out;
}
const isEmailInput = (v = "") => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());
// Mesma regra do backend (strongPassword): não enfraquecer no cliente.
const passwordError = (v = "") =>
  v.length >= 10 && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v)
    ? "" : "Mínimo 10 caracteres, com maiúscula, minúscula e número.";
// Tipo de chave Pix (espelha pixKeyType do backend). null = inválida.
function pixKeyKind(input) {
  const raw = String(input || "").trim();
  if (!raw || raw.length > 140) return null;
  if (isEmailInput(raw)) return "email";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return "aleatoria";
  const digits = onlyDigits(raw);
  if (digits.length === 11 && isValidCPF(digits)) return "cpf";
  if (digits.length === 14 && isValidCNPJ(digits)) return "cnpj";
  const phone = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (/^[1-9][0-9]9[0-9]{8}$/.test(phone) || /^[1-9][0-9][2-5][0-9]{7}$/.test(phone)) return "telefone";
  return null;
}
// Formata a chave enquanto digita sem quebrar e-mail/aleatória. Telefone só
// quando é inequívoco (+55, parênteses ou celular que não é CPF válido);
// CPF/CNPJ ganham a máscara do documento. Colar formatado funciona igual.
function formatPixKeyInput(v) {
  const raw = String(v || "");
  if (raw.includes("@") || /[a-f]/i.test(raw.replace(/simulado/gi, ""))) return raw.trimStart();
  const d = onlyDigits(raw);
  if (!d) return raw.startsWith("+") ? "+" : "";
  const looksPhone = raw.trimStart().startsWith("+") || raw.includes("(")
    || (d.startsWith("55") && d.length > 11)
    || (d.length === 11 && d[2] === "9" && !isValidCPF(d));
  if (looksPhone) return formatPhoneBR(raw.trimStart().startsWith("+") && !d.startsWith("55") ? `55${d}` : d);
  if (d.length <= 11) return formatCPF(d);
  return formatCNPJ(d);
}
/* masks:end */

// Aplica máscara preservando o cursor pela contagem de dígitos antes dele:
// apagar no meio não joga o cursor para o fim.
function applyMask(input, formatter) {
  const caret = input.selectionStart ?? input.value.length;
  const digitsBefore = onlyDigits(input.value.slice(0, caret)).length;
  input.value = formatter(input.value);
  let pos = 0, seen = 0;
  while (pos < input.value.length && seen < digitsBefore) {
    if (/\d/.test(input.value[pos])) seen++;
    pos++;
  }
  try { input.setSelectionRange(pos, pos); } catch { /* input sem seleção */ }
}
// Erro inline curto embaixo do campo, acessível (aria-invalid/describedby).
function setFieldError(input, message) {
  if (!input) return false;
  let err = document.getElementById(`${input.id}Error`);
  if (!err) {
    err = document.createElement("p");
    err.id = `${input.id}Error`;
    err.className = "field-error";
    err.setAttribute("role", "alert");
    (input.closest(".password-wrap") || input).after(err);
  }
  err.textContent = message || "";
  err.hidden = !message;
  input.setAttribute("aria-invalid", message ? "true" : "false");
  if (message) input.setAttribute("aria-describedby", err.id);
  else input.removeAttribute("aria-describedby");
  return !message;
}
// Valida ao sair do campo e limpa o erro ao corrigir; devolve o validador.
function bindValidation(input, validate) {
  if (!input) return () => true;
  const run = () => setFieldError(input, validate(input.value));
  input.addEventListener("blur", run);
  input.addEventListener("input", () => { if (input.getAttribute("aria-invalid") === "true") run(); });
  return run;
}
// Valida todos e foca o primeiro inválido. validators: [fn, ...]
function validateAll(validators) {
  let firstBad = null;
  for (const [input, validate] of validators) {
    if (!setFieldError(input, validate(input.value)) && !firstBad) firstBad = input;
  }
  if (firstBad) { firstBad.focus(); firstBad.scrollIntoView({ block: "center", behavior: "smooth" }); }
  return !firstBad;
}
const statusLabel = (st) => STATUS[st] || String(st || "").replaceAll("_", " ");
// Ícones SVG de um mesmo conjunto (traço consistente), sem emojis na navegação.
const ICONS = {
  home: '<path d="M4 11 12 4l8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-6h4v6"/>',
  briefcase: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V6a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v2"/><path d="M3 13h18"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h5M10 16h5"/>',
  wallet: '<path d="M4 7a2 2 0 0 1 2-2h13v3"/><path d="M4 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H6a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="15" r="1" fill="currentColor" stroke="none"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M5 21c1.5-3.5 4-5 7-5s5.5 1.5 7 5"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  inbox: '<path d="M4 13 6 5h12l2 8v6H4z"/><path d="M4 13h5l1.5 2h3L15 13h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  star: '<path d="m12 4 2.3 4.8L19.5 9.5l-3.8 3.6 1 5.2L12 15.8l-4.7 2.5 1-5.2L4.5 9.5l5.2-.7z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5l3 2"/>',
};
const icon = (name, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ICONS.doc}</svg>`;
// Ilustração de estado vazio: mesmo traço dos ícones, sem imagem externa.
const emptyArt = (iconName) => `<svg class="empty-art" viewBox="0 0 120 84" fill="none" aria-hidden="true" focusable="false">
  <rect x="14" y="12" width="92" height="60" rx="14" fill="#eef3ff" stroke="#cfddff" stroke-width="1.8"/>
  <circle cx="60" cy="38" r="17" fill="#fff" stroke="#cfddff" stroke-width="1.8"/>
  <g transform="translate(48 26)" stroke="#2456e6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[iconName] || ICONS.doc}</g>
  <path d="M38 64h44" stroke="#cfddff" stroke-width="4" stroke-linecap="round"/></svg>`;
const emptyState = (iconName, title, text, actionTab = "", actionLabel = "") => `<div class="card empty">${emptyArt(iconName)}<h3>${title}</h3><p>${text}</p>${actionTab ? `<button class="secondary" data-empty-goto="${esc(actionTab)}">${actionLabel}</button>` : ""}</div>`;
// Avatar com foto (data URL validada) ou iniciais como fallback.
const safePhoto = (url) => typeof url === "string"
  && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url) ? url : null;
const avatarHtml = (name, photoUrl, cls = "") => {
  const photo = safePhoto(photoUrl);
  return photo
    ? `<span class="avatar has-photo ${cls}" aria-hidden="true"><img src="${photo}" alt="" /></span>`
    : `<span class="avatar ${cls}" aria-hidden="true">${esc(initials(name))}</span>`;
};
// Selo de verificado só com dado real do estado; nota real ou "Sem avaliações".
const verifiedBadge = (verified) => verified
  ? `<span class="verified" title="Documento verificado na plataforma">${icon("check", "ic tiny")}Verificado</span>` : "";
const ratingText = (avg, count) => count
  ? `<span class="rating-inline" aria-label="Nota ${String(avg).replace(".", ",")} de 5, ${count} avaliações">★ ${String(avg).replace(".", ",")} <span class="muted">(${count})</span></span>`
  : `<span class="muted">Sem avaliações</span>`;
// Linha compacta da outra parte: foto/iniciais + nome + verificado + reputação.
const partyLine = (name, photoUrl, verified, ratingAvg, ratingCount, extra = "") => `<div class="party">
  ${avatarHtml(name, photoUrl, "small")}
  <span class="party-main"><strong class="clamp1" title="${esc(name || "")}">${esc(name || "")}</strong>
  <span class="party-meta">${verifiedBadge(verified)}${ratingText(ratingAvg, ratingCount)}${extra ? `<span class="muted clamp1">${extra}</span>` : ""}</span></span></div>`;
const starsHtml = (n) => `<span class="rating" aria-label="${n} de 5 estrelas">${"★".repeat(n)}${"☆".repeat(5 - n)}</span>`;
function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3400);
}
const api = (path, options) => apiClient.request(path, options);
const post = (path, body) => apiClient.post(path, body);

function renderNav() {
  topNav.innerHTML = session
    ? `<span class="navwho">${avatarHtml(session.user.name, session.user.photoDataUrl)}
       <span class="who"><strong>${esc(session.user.name)}</strong><br/><span class="muted small">${session.user.role === "empresa" ? "Empresa" : "Freelancer"}</span></span></span>
       <button class="ghost" id="logoutBtn">Sair</button>`
    : `<span class="badge teal">${DEMO ? "Demonstração" : "Protótipo · escrow simulado"}</span>`;
  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    stopCamera();
    // Revoga os tokens no servidor (best-effort) antes de limpar o aparelho.
    try { await post("/api/auth/logout"); } catch { /* sessão local é limpa de qualquer forma */ }
    session = null; navCounts = { mensagens: 0, notificacoes: 0 }; localStorage.removeItem("session"); localStorage.removeItem("msgTo"); tab = "inicio"; render();
  });
}

/* ---------------- Landing + login/cadastro ---------------- */
function viewAuth() {
  app.innerHTML = `
  <section class="hero">
    <div class="hero-copy">
      <span class="badge teal">Freelancer recebe 100% da diária</span>
      <h1>Contrate freelancers com <span class="grad">segurança</span>.</h1>
      <p class="lead">Taxa só da empresa. Pagamento retido até a entrega e check-in por QR.</p>
      <div class="hero-ctas">
        <button type="button" data-cta="empresa">Quero contratar</button>
        <button type="button" class="secondary" data-cta="freelancer">Quero trabalhar</button>
      </div>
      <div class="trust" aria-label="Garantias">
        <div><b>R$ 100 → R$ 100</b><small>diária integral</small></div>
        <div><b>100%</b><small>estorno sem preencher</small></div>
        <div><b>QR · 5 min</b><small>uso único</small></div>
      </div>
      <ol class="steps" aria-label="Como funciona">
        <li class="step"><b>1</b><strong>Publique</strong><span>Empresa com CNPJ</span></li>
        <li class="step"><b>2</b><strong>Pague</strong><span>Valor retido</span></li>
        <li class="step"><b>3</b><strong>Check-in</strong><span>Código MF-</span></li>
        <li class="step"><b>4</b><strong>Receba</strong><span>Até 48h</span></li>
      </ol>
    </div>
    <div class="card auth-card" id="authCard">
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
        <label for="fName">Nome completo ou razão social</label>
        <input id="fName" autocomplete="name" maxlength="120" value="${esc(authDraft.name)}" />
        <label for="fDoc">${authRole === "empresa" ? "CNPJ" : "CPF ou CNPJ"}</label>
        <input id="fDoc" inputmode="numeric" autocomplete="off" maxlength="${authRole === "empresa" ? 18 : 18}"
          placeholder="${authRole === "empresa" ? "00.000.000/0000-00" : "000.000.000-00"}" value="${esc(authDraft.document)}" />` : ""}
      <label for="fEmail">E-mail</label>
      <input id="fEmail" type="email" maxlength="254" inputmode="email" autocomplete="email" placeholder="voce@exemplo.com" value="${esc(authDraft.email)}" />
      <label for="fPassword">Senha</label>
      <span class="password-wrap">
        <input id="fPassword" type="password" maxlength="128" autocomplete="${authMode === "login" ? "current-password" : "new-password"}" />
        <button type="button" class="ghost pw-toggle" id="pwToggle" aria-label="Mostrar senha" aria-pressed="false">Mostrar</button>
      </span>
      ${authMode === "register" ? `<p class="muted small pw-hint">Mínimo 10 caracteres, com maiúscula, minúscula e número.</p>` : ""}
      <div class="row" style="margin-top:16px">
        <button id="authBtn" style="flex:1">${authMode === "login" ? "Entrar" : "Cadastrar e entrar"}</button>
      </div>
      <hr style="border:0;border-top:1px solid var(--border);margin:20px 0" />
      <p class="muted" style="font-size:13px;margin:0 0 10px">Contas de demonstração (senha <code>Demo@12345</code>):</p>
      <div class="alt-actions">
        <button class="secondary" data-demo="empresa@demo.com">Entrar como empresa</button>
        <button class="secondary" data-demo="freelancer@demo.com">Entrar como freelancer</button>
      </div>
    </div>
  </section>`;
  const captureDraft = () => {
    authDraft.name = document.getElementById("fName")?.value ?? authDraft.name;
    authDraft.document = document.getElementById("fDoc")?.value ?? authDraft.document;
    authDraft.email = document.getElementById("fEmail")?.value ?? authDraft.email;
  };
  app.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => { captureDraft(); authMode = b.dataset.mode; render(); });
  app.querySelectorAll("[data-role]").forEach((b) => b.onclick = () => { captureDraft(); authRole = b.dataset.role; authDraft.document = formatDocument(authDraft.document, authRole); render(); });
  app.querySelectorAll("[data-cta]").forEach((b) => b.onclick = () => {
    captureDraft(); authMode = "register"; authRole = b.dataset.cta;
    authDraft.document = formatDocument(authDraft.document, authRole); render();
    document.getElementById("authCard")?.scrollIntoView({ block: "start", behavior: "smooth" });
    document.getElementById("fName")?.focus({ preventScroll: true });
  });
  app.querySelectorAll("[data-demo]").forEach((b) => b.onclick = async () => {
    try { session = await post("/api/auth/login", { email: b.dataset.demo, password: "Demo@12345" }); saveSession(); }
    catch (e) { toast(e.message); }
  });
  const docEl = document.getElementById("fDoc");
  docEl?.addEventListener("input", () => applyMask(docEl, (v) => formatDocument(v, authRole)));
  const validators = [];
  if (authMode === "register") {
    validators.push([document.getElementById("fName"),
      (v) => v.trim().length >= 3 ? "" : "Informe o nome completo ou razão social."]);
    validators.push([docEl, (v) => documentError(authRole, v)]);
  }
  validators.push([document.getElementById("fEmail"),
    (v) => isEmailInput(v) ? "" : "E-mail inválido. Ex.: voce@exemplo.com"]);
  validators.push([document.getElementById("fPassword"),
    (v) => authMode === "login" ? (v ? "" : "Informe a senha.") : passwordError(v)]);
  validators.forEach(([input, validate]) => bindValidation(input, validate));
  document.getElementById("pwToggle").onclick = (e) => {
    const pw = document.getElementById("fPassword");
    const show = pw.type === "password";
    pw.type = show ? "text" : "password";
    e.currentTarget.textContent = show ? "Ocultar" : "Mostrar";
    e.currentTarget.setAttribute("aria-pressed", String(show));
    e.currentTarget.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    pw.focus();
  };
  app.querySelectorAll("#fEmail, #fPassword, #fName, #fDoc").forEach((input) =>
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") document.getElementById("authBtn").click(); }));
  document.getElementById("authBtn").onclick = async () => {
    if (!validateAll(validators)) return;
    try {
      const email = document.getElementById("fEmail").value.trim();
      const password = document.getElementById("fPassword").value;
      session = authMode === "login"
        ? await post("/api/auth/login", { email, password })
        : await post("/api/auth/register", { role: authRole, name: document.getElementById("fName").value.trim(),
            document: onlyDigits(docEl.value), email, password });
      saveSession();
    } catch (e) { toast(e.message); }
  };
}
function saveSession() { localStorage.setItem("session", JSON.stringify(session)); tab = "inicio"; render(); toast(`Bem-vindo(a), ${session.user.name}!`); }

/* ---------------- Dashboards ---------------- */
const TABS = {
  empresa: [["inicio", "Início"], ["vagas", "Minhas vagas"], ["publicar", "Publicar"], ["candidaturas", "Candidaturas"], ["contratos", "Contratos"], ["carteira", "Carteira"], ["mensagens", "Mensagens"], ["notificacoes", "Avisos"], ["avaliacoes", "Avaliações"], ["perfil", "Perfil"], ["regras", "Regras"]],
  freelancer: [["inicio", "Início"], ["vagas", "Vagas"], ["candidaturas", "Candidaturas"], ["contratos", "Contratos"], ["carteira", "Carteira"], ["mensagens", "Mensagens"], ["notificacoes", "Avisos"], ["avaliacoes", "Avaliações"], ["perfil", "Perfil"], ["regras", "Regras"]],
};
const BOTTOM = [["inicio", "home", "Início"], ["vagas", "briefcase", "Vagas"], ["contratos", "doc", "Contratos"],
  ["mensagens", "chat", "Mensagens"], ["notificacoes", "bell", "Avisos"], ["perfil", "user", "Perfil"]];
// Contadores de não lidas (mensagens/avisos) na navegação. Buscados sem travar
// a tela; atualizam a cada render (ler mensagens/avisos re-renderiza a tela).
let navCounts = { mensagens: 0, notificacoes: 0 };
let navCountsSeq = 0;
const countBadge = (id) => {
  const n = navCounts[id] || 0;
  return n ? `<span class="count-badge" aria-hidden="true">${n > 9 ? "9+" : n}</span>` : "";
};
const countLabel = (id, label) => {
  const n = navCounts[id] || 0;
  if (!n) return label;
  return `${label}, ${n} ${id === "mensagens" ? "mensagens não lidas" : "avisos não lidos"}`;
};
async function refreshNavCounts() {
  if (!session) return;
  const seq = ++navCountsSeq;
  try {
    const [dash, notif] = await Promise.all([
      api("/api/dashboard"),
      api("/api/notifications").catch(() => ({ notifications: [] })),
    ]);
    if (seq !== navCountsSeq || !session) return;
    navCounts = { mensagens: dash.messages || 0, notificacoes: notif.notifications.length };
    document.querySelectorAll("[data-count-for]").forEach((el) => {
      el.outerHTML = `<span data-count-for="${el.dataset.countFor}">${countBadge(el.dataset.countFor)}</span>`;
    });
    document.querySelectorAll("[data-tab]").forEach((b) => {
      const label = b.dataset.label;
      if (label) b.setAttribute("aria-label", countLabel(b.dataset.tab, label));
    });
  } catch { /* contador é enfeite: nunca quebra a navegação */ }
}
async function viewDashboard() {
  const role = session.user.role;
  const firstName = session.user.name.trim().split(/\s+/)[0];
  app.innerHTML = `<div class="dashhead">
    <div><h1>Olá, ${esc(firstName)}</h1>
    <p class="muted">${role === "empresa" ? "Empresa" : "Freelancer"} · ${esc(session.user.documentType || "Documento")} ${esc(session.user.documentMasked || "")}</p></div></div>
    <nav class="tabs" aria-label="Seções">${TABS[role].map(([id, label]) => `<button data-tab="${esc(id)}" data-label="${esc(label)}" aria-label="${esc(countLabel(id, label))}" class="${tab === id ? "active" : ""}" ${tab === id ? 'aria-current="page"' : ""}>${label}<span data-count-for="${esc(id)}">${countBadge(id)}</span></button>`).join("")}</nav>
    <section id="panel"><p class="muted">Carregando…</p></section>
    ${role === "empresa" && tab !== "publicar" ? `<button class="fab" id="fabPublish" aria-label="Publicar vaga">${icon("plus")}<span>Publicar vaga</span></button>` : ""}
    <nav class="bottomnav" aria-label="Navegação principal">${BOTTOM.map(([id, iconName, label]) =>
      `<button data-tab="${esc(id)}" data-label="${esc(label)}" aria-label="${esc(countLabel(id, label))}" class="${tab === id ? "active" : ""}" ${tab === id ? 'aria-current="page"' : ""}>${icon(iconName)}<span>${label}</span><span data-count-for="${esc(id)}">${countBadge(id)}</span></button>`).join("")}</nav>`;
  document.body.classList.toggle("has-fab", role === "empresa" && tab !== "publicar");
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo({ top: 0 }); });
  document.getElementById("fabPublish")?.addEventListener("click", () => { tab = "publicar"; render(); window.scrollTo({ top: 0 }); });
  refreshNavCounts();
  const panel = document.getElementById("panel");
  try {
    if (tab === "inicio") return panelInicio(panel, role);
    if (tab === "vagas") return panelVagas(panel, role);
    if (tab === "publicar") return panelPublicar(panel);
    if (tab === "candidaturas") return panelCandidaturas(panel, role);
    if (tab === "contratos") return panelContratos(panel, role);
    if (tab === "carteira" || tab === "pagamentos") return panelCarteira(panel, role);
    if (tab === "mensagens") return panelMensagens(panel);
    if (tab === "notificacoes") return panelNotificacoes(panel);
    if (tab === "avaliacoes") return panelAvaliacoes(panel);
    if (tab === "perfil") return panelPerfil(panel, role);
    if (tab === "regras") { panel.innerHTML = `<h2>Regras</h2>${rulesHtml}`; return; }
  } catch (e) { panel.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}

async function panelInicio(panel, role) {
  const [d, notif, wallet] = await Promise.all([
    api("/api/dashboard"),
    api("/api/notifications").catch(() => ({ notifications: [] })),
    api("/api/wallet").catch(() => null),
  ]);
  const available = wallet?.balances?.availableCents || 0;
  const mini = [
    ["Retido", money(d.paymentsHeldCents)],
    [role === "empresa" ? "Vagas abertas" : "Vagas", d.openJobs],
    ["Contratos", d.activeContracts],
    ["Mensagens", d.messages],
  ];
  panel.innerHTML = `
    <section class="balance-card" aria-label="Saldo disponível">
      <div><span class="muted">Disponível para saque</span>
      <b>${money(available)}</b>
      <span class="muted small">${role === "freelancer" ? "100% da diária liberada · simulado" : "Estornos recebidos · simulado"}</span></div>
      <button class="secondary" data-goto="carteira">Carteira</button>
    </section>
    <div class="mini-stats">${mini.map(([label, value]) =>
      `<div class="card mini-stat"><span class="muted">${label}</span><b>${value}</b></div>`).join("")}</div>
    ${role === "empresa" && d.pendingPayments ? `<div class="card alert alert-row"><div>
      <h3>${d.pendingPayments} ${d.pendingPayments === 1 ? "vaga aguardando" : "vagas aguardando"} pagamento</h3>
      <p class="muted">Ainda não ${d.pendingPayments === 1 ? "está visível" : "estão visíveis"}. Pague (simulado) ou cancele sem cobrança.</p></div>
      <button data-goto="vagas">Pagar agora</button></div>` : ""}
    ${notif.notifications.length ? `<div class="card alert alert-row"><div>
      <h3>${notif.notifications.length} ${notif.notifications.length === 1 ? "aviso" : "avisos"}</h3>
      <p class="muted clamp2">${esc(notif.notifications[0].title)} — ${esc(notif.notifications[0].detail)}</p></div>
      <button class="secondary" data-goto="notificacoes">Ver avisos</button></div>` : ""}
    <div class="quick">
      ${role === "empresa"
        ? `<button data-goto="publicar"><strong>Publicar vaga</strong><span>Diária + taxa de 10%.</span></button>
           <button data-goto="candidaturas"><strong>Candidaturas</strong><span>Aceite e inicie o contrato.</span></button>`
        : `<button data-goto="vagas"><strong>Ver vagas</strong><span>Serviços abertos para você.</span></button>
           <button data-goto="candidaturas"><strong>Candidaturas</strong><span>Acompanhe suas inscrições.</span></button>`}
      <button data-goto="mensagens"><strong>Mensagens</strong><span>${d.messages ? `${d.messages} nova(s).` : "Converse pela plataforma."}</span></button>
      <button data-goto="notificacoes"><strong>Avisos</strong><span>${notif.notifications.length ? `${notif.notifications.length} pendente(s).` : "Tudo em dia."}</span></button>
    </div>`;
  panel.querySelectorAll("[data-goto]").forEach((b) => b.onclick = () => { tab = b.dataset.goto; render(); window.scrollTo({ top: 0 }); });
}

// Estado da busca/filtros de vagas (freelancer). Debounce + sequência evitam
// corrida de respostas: só a última consulta atualiza a grade.
const jobFilters = { q: "", category: "", location: "", min: "", max: "", sort: "recent", open: false };
let jobFacets = { categories: [], locations: [] };
let jobSearchSeq = 0, jobSearchTimer = null;
const jobFiltersActive = () => Boolean(jobFilters.q || jobFilters.category || jobFilters.location
  || jobFilters.min || jobFilters.max || jobFilters.sort !== "recent");

async function panelVagas(panel, role) {
  if (role === "empresa") {
    const { jobs } = await api("/api/jobs?mine=1");
    visibleJobs = new Map(jobs.map((j) => [j.id, j]));
    panel.innerHTML = `<div class="row spread section-head"><p class="muted count">${jobs.length} ${jobs.length === 1 ? "vaga" : "vagas"}</p>
      <button data-goto="publicar">Publicar vaga</button></div>
      <div class="grid" id="jobGrid">${jobs.map((j) => jobCard(j, role)).join("")
        || emptyState("briefcase", "Nenhuma vaga ainda", "Publique a primeira vaga.", "publicar", "Publicar vaga")}</div>`;
    bindJobButtons(panel);
    panel.querySelectorAll("[data-goto]").forEach((b) => b.onclick = () => { tab = b.dataset.goto; render(); window.scrollTo({ top: 0 }); });
    return;
  }
  const f = jobFilters;
  panel.innerHTML = `
    <div class="jobs-toolbar">
    <div class="searchbar">
      <input id="search" type="search" aria-label="Buscar vagas" placeholder="Buscar vaga, categoria ou cidade…"
        value="${esc(f.q)}" autocomplete="off" />
      <button class="secondary" id="filtersToggle" aria-expanded="${f.open}" aria-controls="filtersPanel">Filtros</button>
    </div>
    <div class="filters ${f.open ? "open" : ""}" id="filtersPanel">
      <div><label for="fCategory">Categoria</label>
        <select id="fCategory"><option value="">Todas</option></select></div>
      <div><label for="fLocation">Local</label>
        <select id="fLocation"><option value="">Todos</option></select></div>
      <div><label for="fMin">Diária mín. (R$)</label>
        <input id="fMin" inputmode="numeric" autocomplete="off" placeholder="0,00" value="${esc(f.min)}" /></div>
      <div><label for="fMax">Diária máx. (R$)</label>
        <input id="fMax" inputmode="numeric" autocomplete="off" placeholder="Sem teto" value="${esc(f.max)}" /></div>
      <div><label for="fSort">Ordenar</label>
        <select id="fSort">
          <option value="recent" ${f.sort === "recent" ? "selected" : ""}>Mais recentes</option>
          <option value="daily_desc" ${f.sort === "daily_desc" ? "selected" : ""}>Maior diária</option>
          <option value="daily_asc" ${f.sort === "daily_asc" ? "selected" : ""}>Menor diária</option>
        </select></div>
      <button class="secondary" id="clearFilters">Limpar filtros</button>
    </div>
    <div class="chips active-filters" id="activeFilters"></div>
    </div>
    <p class="muted count" id="jobCount" aria-live="polite">Carregando…</p>
    <div class="grid" id="jobGrid"></div>`;

  const fillOptions = (id, values, current, allLabel) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = `<option value="">${allLabel}</option>`
      + values.map((v) => `<option value="${esc(v)}" ${v === current ? "selected" : ""}>${esc(v)}</option>`).join("");
  };
  const renderChips = () => {
    const chips = [];
    if (f.q) chips.push(["q", `“${f.q}”`]);
    if (f.category) chips.push(["category", f.category]);
    if (f.location) chips.push(["location", f.location]);
    if (f.min) chips.push(["min", `a partir de ${money(parseMoneyToCents(f.min))}`]);
    if (f.max) chips.push(["max", `até ${money(parseMoneyToCents(f.max))}`]);
    if (f.sort !== "recent") chips.push(["sort", f.sort === "daily_desc" ? "Maior diária" : "Menor diária"]);
    document.getElementById("activeFilters").innerHTML = chips
      .map(([key, label]) => `<button class="chip" data-clear="${key}" aria-label="Remover filtro ${esc(label)}">${esc(label)} ✕</button>`).join("");
    panel.querySelectorAll("[data-clear]").forEach((b) => b.onclick = () => {
      const key = b.dataset.clear;
      if (key === "sort") f.sort = "recent"; else f[key] = "";
      syncInputs(); loadJobs();
    });
  };
  const syncInputs = () => {
    document.getElementById("search").value = f.q;
    fillOptions("fCategory", jobFacets.categories, f.category, "Todas");
    fillOptions("fLocation", jobFacets.locations, f.location, "Todos");
    document.getElementById("fMin").value = f.min;
    document.getElementById("fMax").value = f.max;
    document.getElementById("fSort").value = f.sort;
  };
  const clearAll = () => {
    Object.assign(f, { q: "", category: "", location: "", min: "", max: "", sort: "recent" });
    syncInputs(); loadJobs();
  };
  async function loadJobs() {
    const seq = ++jobSearchSeq;
    const params = new URLSearchParams();
    if (f.q) params.set("q", f.q);
    if (f.category) params.set("category", f.category);
    if (f.location) params.set("location", f.location);
    const minCents = parseMoneyToCents(f.min), maxCents = parseMoneyToCents(f.max);
    const rangeError = f.min && f.max && minCents > maxCents ? "A diária mínima não pode passar da máxima." : "";
    setFieldError(document.getElementById("fMax"), rangeError);
    if (rangeError) { document.getElementById("jobCount").textContent = rangeError; renderChips(); return; }
    if (f.min) params.set("minDailyCents", String(minCents));
    if (f.max) params.set("maxDailyCents", String(maxCents));
    if (f.sort !== "recent") params.set("sort", f.sort);
    try {
      const data = await api(`/api/jobs?${params}`);
      if (seq !== jobSearchSeq || !document.getElementById("jobGrid")) return; // resposta antiga
      if (data.filters) { jobFacets = data.filters; syncInputs(); }
      renderChips();
      document.getElementById("jobCount").textContent =
        `${data.total} ${data.total === 1 ? "vaga" : "vagas"}`;
      visibleJobs = new Map(data.jobs.map((j) => [j.id, j]));
      document.getElementById("jobGrid").innerHTML = data.jobs.map((j) => jobCard(j, role)).join("")
        || `<div class="card empty">${emptyArt("search")}<h3>Nenhuma vaga encontrada</h3>
            <p>Ajuste a busca ou limpe os filtros.</p>
            ${jobFiltersActive() ? `<button class="secondary" id="emptyClear">Limpar filtros</button>` : ""}</div>`;
      document.getElementById("emptyClear")?.addEventListener("click", clearAll);
      bindJobButtons(panel);
    } catch (e) {
      if (seq !== jobSearchSeq) return;
      document.getElementById("jobCount").textContent = e.message;
    }
  }
  const debounced = () => { clearTimeout(jobSearchTimer); jobSearchTimer = setTimeout(loadJobs, 300); };
  document.getElementById("search").addEventListener("input", (e) => { f.q = e.target.value.trim(); debounced(); });
  document.getElementById("fCategory").addEventListener("change", (e) => { f.category = e.target.value; loadJobs(); });
  document.getElementById("fLocation").addEventListener("change", (e) => { f.location = e.target.value; loadJobs(); });
  document.getElementById("fSort").addEventListener("change", (e) => { f.sort = e.target.value; loadJobs(); });
  for (const [id, key] of [["fMin", "min"], ["fMax", "max"]]) {
    const el = document.getElementById(id);
    el.addEventListener("input", () => { applyMask(el, formatMoneyInput); f[key] = el.value; debounced(); });
    el.addEventListener("blur", () => {
      const minCents = parseMoneyToCents(f.min), maxCents = parseMoneyToCents(f.max);
      setFieldError(document.getElementById("fMax"),
        f.min && f.max && minCents > maxCents ? "A diária mínima não pode passar da máxima." : "");
    });
  }
  document.getElementById("clearFilters").onclick = clearAll;
  document.getElementById("filtersToggle").onclick = (e) => {
    f.open = !f.open;
    document.getElementById("filtersPanel").classList.toggle("open", f.open);
    e.currentTarget.setAttribute("aria-expanded", String(f.open));
  };
  syncInputs();
  await loadJobs();
}
const jobCard = (j, role) => `<article class="card hover">
  <div class="badge-row"><span class="badge">${esc(j.category)}</span><span class="badge ok">${esc(statusLabel(j.status))}</span></div>
  <h3 class="clamp2" style="margin-top:10px" title="${esc(j.title)}">${esc(j.title)}</h3>
  ${partyLine(j.companyName, j.companyPhotoUrl, j.companyVerified, j.companyRatingAvg, j.companyRatingCount)}
  <p class="muted clamp1" title="${esc(j.location)}">${esc(j.location)}</p>
  <p class="clamp2">${esc(j.description)}</p>
  ${role === "freelancer"
    ? `<p class="muted small">Taxa paga pela empresa — <strong>sem desconto para você</strong>.</p>`
    : `<p class="muted small">${breakdown(j.dailyCents ?? j.budgetCents, j.feeCents, j.totalCents)}${j.creditAppliedCents ? `<br/>Crédito aplicado: <strong>${money(j.creditAppliedCents)}</strong> · cobrado (simulado): <strong>${money(j.chargedCents)}</strong>` : ""}</p>`}
  <div class="card-actions">
    <div class="price">${role === "freelancer" ? `Você recebe ${money(j.dailyCents ?? j.budgetCents)}` : money(j.dailyCents ?? j.budgetCents)} <span class="muted small">${role === "freelancer" ? "· 100% da diária" : "diária do freelancer"}</span></div>
    ${role === "freelancer" ? `<div class="row actions"><button data-apply="${esc(j.id)}">Candidatar-se</button></div>
      <p class="muted small">A conversa com a empresa abre após a candidatura (proteção contra golpes).</p>` : ""}
    ${role === "empresa" && j.status === "aguardando_pagamento" ? `<div class="row actions"><button data-pay-job="${esc(j.id)}">Pagar agora (simulado)</button>
      <button class="secondary" data-cancel-job="${esc(j.id)}">Cancelar sem cobrança</button></div>` : ""}
    ${role === "empresa" && j.status === "aberta" ? `<div class="row actions"><button class="secondary" data-cancel-job="${esc(j.id)}">Cancelar vaga (estorno de 100%)</button></div>` : ""}
    ${role === "empresa" ? `<div class="row actions"><button class="secondary" data-service-contract="${esc(j.id)}">Ver contrato aceito</button></div>` : ""}
  </div>
  ${role === "empresa" && j.status === "aguardando_pagamento" ? `<p class="muted small">Ainda não publicada: confirme o pagamento simulado de <strong>${money(j.chargedCents)}</strong> para ela ficar visível. Nada foi cobrado ainda.</p>` : ""}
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
  panel.querySelectorAll("[data-apply]").forEach((b) => b.onclick = () => {
    const job = visibleJobs.get(b.dataset.apply);
    if (!job) return toast("Vaga não encontrada. Recarregue a lista.");
    openServiceContractAccept(job, "freelancer", b, async () => {
      await post(`/api/jobs/${job.id}/apply`, {
        message: "Olá! Tenho interesse e disponibilidade para este serviço.",
        serviceContractAccepted: true, serviceContractVersion: SERVICE_CONTRACT_VERSION,
      });
      toast("Candidatura enviada com contrato aceito!");
      render();
    });
  });
  bindServiceContractButtons(panel);
  panel.querySelectorAll("[data-msg]").forEach((b) => b.onclick = () => {
    localStorage.setItem("msgTo", JSON.stringify({ id: b.dataset.msg, name: b.dataset.name }));
    tab = "mensagens"; render();
  });
}

async function panelPublicar(panel) {
  const finance = await api("/api/finance").catch(() => null);
  const credit = finance?.totals?.creditBalanceCents || 0;
  panel.innerHTML = `<div class="card form-card"><h2>Publicar vaga</h2>
    <p class="muted">Freelancer recebe <strong>100% da diária</strong>. Você paga a diária + <strong>taxa de 10%</strong> (simulado) para publicar.</p>
    ${credit ? `<p class="badge teal">Crédito disponível: ${money(credit)} — será abatido automaticamente desta vaga.</p>` : ""}
    <label for="jTitle">Título</label><input id="jTitle" maxlength="120" placeholder="Ex.: Instalação de ar-condicionado" />
    <div class="form-grid">
      <div><label for="jCategory">Categoria</label><input id="jCategory" maxlength="60" placeholder="Ex.: Manutenção" /></div>
      <div><label for="jLocation">Local</label><input id="jLocation" maxlength="120" placeholder="Ex.: São Paulo/SP" /></div>
    </div>
    <label for="jBudget">Diária do freelancer (R$)</label><input id="jBudget" inputmode="numeric" autocomplete="off" placeholder="100,00" />
    <p id="feeBreakdown" class="summary-box" aria-live="polite">Informe a diária para ver a quebra: diária + taxa de 10% = total retido.</p>
    <label for="jDesc">Descrição</label><textarea id="jDesc" maxlength="2000" placeholder="Escopo, prazo e requisitos. Lembrete: check-in por QR na chegada."></textarea>
    <button id="publishBtn" style="margin-top:16px">Revisar contrato e continuar</button></div>`;
  const budgetEl = document.getElementById("jBudget");
  const updateBreakdown = () => {
    const daily = parseMoneyToCents(budgetEl.value);
    const el = document.getElementById("feeBreakdown");
    if (!daily || daily <= 0) { el.textContent = "Informe a diária para ver a quebra: diária + taxa de 10% = total retido."; return; }
    const fee = feeOf(daily), total = daily + fee, applied = Math.min(credit, total);
    el.innerHTML = `${breakdown(daily, fee, total)}${applied ? `<br/>Crédito aplicado: <strong>${money(applied)}</strong> · você paga agora (simulado): <strong>${money(total - applied)}</strong>` : ""}`;
  };
  budgetEl.addEventListener("input", () => { applyMask(budgetEl, formatMoneyInput); updateBreakdown(); });
  const publishValidators = [
    [document.getElementById("jTitle"), (v) => v.trim() ? "" : "Informe o título da vaga."],
    [document.getElementById("jCategory"), (v) => v.trim() ? "" : "Informe a categoria."],
    [document.getElementById("jLocation"), (v) => v.trim() ? "" : "Informe o local."],
    [budgetEl, (v) => parseMoneyToCents(v) > 0 ? "" : "Informe uma diária maior que zero."],
    [document.getElementById("jDesc"), (v) => v.trim() ? "" : "Descreva o serviço."],
  ];
  publishValidators.forEach(([input, validate]) => bindValidation(input, validate));
  document.getElementById("publishBtn").onclick = () => {
    if (!validateAll(publishValidators)) return;
    const dailyCents = parseMoneyToCents(budgetEl.value);
    const draft = {
      title: jTitle.value.trim(), category: jCategory.value.trim(), location: jLocation.value.trim(),
      description: jDesc.value.trim(), budgetCents: dailyCents, dailyCents,
      feeCents: feeOf(dailyCents), totalCents: dailyCents + feeOf(dailyCents),
      companyName: session?.user?.name,
    };
    // Contrato antes do pagamento: voltar não perde o preenchido.
    openServiceContractAccept(draft, "empresa", document.getElementById("publishBtn"), async () => {
      const { job } = await post("/api/jobs", {
        title: draft.title, category: draft.category, location: draft.location,
        description: draft.description, budgetCents: draft.budgetCents,
        serviceContractAccepted: true, serviceContractVersion: SERVICE_CONTRACT_VERSION,
      });
      // A vaga nasce aguardando pagamento: nada é cobrado/publicado ainda.
      panelPagamento(panel, job);
      window.scrollTo({ top: 0 });
    });
  };
}

/* Etapa de pagamento simulado: a vaga só é publicada após confirmar aqui.
   Código Pix FICTÍCIO (SIMULADO-…), nunca um payload Pix real válido. */
function panelPagamento(panel, job) {
  document.body.classList.add("paying"); // FAB some nesta etapa (CSS)
  const daily = job.dailyCents ?? job.budgetCents;
  const fee = job.feeCents ?? feeOf(daily);
  const total = job.totalCents ?? daily + fee;
  const creditApplied = job.creditAppliedCents || 0;
  const charged = job.chargedCents ?? total - creditApplied;
  const code = job.simulatedPixCode || job.payment?.simulatedPixCode || "SIMULADO-MEU-FREE";
  panel.innerHTML = `<div class="card paycard">
    <span class="badge warn">Pagamento simulado — nenhum Pix real é feito ${DEMO ? "nesta demonstração" : "neste protótipo"}</span>
    <h2 style="margin-top:12px">Confirme o pagamento para publicar a vaga</h2>
    <p class="muted clamp2" title="${esc(job.title)}">“${esc(job.title)}” ainda <strong>não está visível</strong>. ${charged > 0 ? "Confirme para publicar." : "Crédito cobre tudo: confirme sem cobrança."}</p>
    <dl class="kv paykv">
      <dt>Diária do freelancer (100% para ele)</dt><dd>${money(daily)}</dd>
      <dt>Taxa Meu Free (10%, só da empresa)</dt><dd>${money(fee)}</dd>
      ${creditApplied ? `<dt>Crédito aplicado</dt><dd>− ${money(creditApplied)}</dd>` : ""}
      <dt>Total a pagar (simulado)</dt><dd class="paytotal">${money(charged)}</dd>
    </dl>
    ${charged > 0 ? `<div class="fakqr" role="img" aria-label="QR code Pix simulado de demonstração"><span>QR Pix<br/>SIMULADO</span></div>
    <p class="muted small" style="text-align:center">Código Pix simulado (fictício, não pague de verdade):<br/><code>${esc(code)}</code></p>` : ""}
    <p class="muted small">A taxa é só sua: o freelancer recebe a diária integral. Confirmar retém ${money(total)} (simulado) e publica. Cancelar: <strong>sem cobrança</strong>${creditApplied ? ", crédito restaurado" : ""}.</p>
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

const REJECT_REASONS = [
  "Perfil não combina com a vaga",
  "Experiência insuficiente",
  "Disponibilidade não atende",
  "Já escolhemos outro profissional",
  "Outro motivo",
];
// Confirmação enxuta de recusa: motivos tocáveis + mensagem curta opcional.
// Esc/clique fora/Cancelar fecham sem alterar nada; foco entra no modal e volta ao botão.
function openRejectModal(application, trigger) {
  document.querySelector(".modal-backdrop")?.remove();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="rejectTitle">
    <h2 id="rejectTitle">Recusar candidatura</h2>
    <p class="muted clamp2">${esc(application.freelancerName || "Freelancer")} · ${esc(application.jobTitle || "Vaga")}</p>
    <fieldset class="reason-list"><legend>Motivo</legend>
      ${REJECT_REASONS.map((reason, i) => `<label class="reason-option">
        <input type="radio" name="rejectReason" value="${esc(reason)}" ${i === 0 ? "checked" : ""} />
        <span>${esc(reason)}</span></label>`).join("")}
    </fieldset>
    <label for="rejectMessage">Mensagem ao freelancer <span class="muted">(opcional)</span></label>
    <textarea id="rejectMessage" maxlength="280" placeholder="Ex.: Obrigado pelo interesse; desta vez precisamos de outro perfil."></textarea>
    <p class="muted small" id="rejectCount" aria-live="polite">0/280</p>
    <div class="row modal-actions">
      <button class="secondary" id="rejectCancel" type="button">Cancelar</button>
      <button class="danger" id="rejectConfirm" type="button">Confirmar recusa</button>
    </div></div>`;
  document.body.appendChild(backdrop);
  const close = () => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey);
    trigger?.focus();
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector("#rejectCancel").onclick = close;
  const messageEl = backdrop.querySelector("#rejectMessage");
  messageEl.addEventListener("input", () => {
    backdrop.querySelector("#rejectCount").textContent = `${messageEl.value.length}/280`;
  });
  backdrop.querySelector("#rejectConfirm").onclick = async () => {
    const reason = backdrop.querySelector('input[name="rejectReason"]:checked')?.value || "";
    try {
      await post(`/api/applications/${application.id}/reject`, { reason, message: messageEl.value.trim() });
      close();
      toast("Candidatura recusada. O freelancer foi avisado com o motivo.");
      render();
    } catch (e) { toast(e.message); }
  };
  backdrop.querySelector('input[name="rejectReason"]')?.focus();
}

async function panelCandidaturas(panel, role) {
  const { applications } = await api("/api/applications");
  panel.innerHTML = `<div class="grid">${applications.map((a) => `<article class="card">
    <div class="badge-row"><span class="badge ${a.status === "aceita" ? "ok" : a.status === "recusada" ? "bad" : "warn"}">${esc(statusLabel(a.status))}</span></div>
    <h3 style="margin-top:10px">${esc(a.jobTitle || "Vaga")}</h3>
    ${role === "empresa"
      ? partyLine(a.freelancerName, a.freelancerPhotoUrl, a.freelancerVerified, a.freelancerRatingAvg, a.freelancerRatingCount)
      : partyLine(a.companyName, a.companyPhotoUrl, a.companyVerified, a.companyRatingAvg, a.companyRatingCount)}
    ${a.message ? `<p>${esc(a.message)}</p>` : ""}
    ${a.status === "recusada" ? `<div class="msg reject-note"><strong>Motivo:</strong> ${esc(a.rejectReason || "Vaga preenchida por outro profissional")}
      ${a.rejectMessage ? `<br/><span class="muted">“${esc(a.rejectMessage)}”</span>` : ""}</div>` : ""}
    ${role === "empresa" && a.status === "pendente" ? `<div class="actions-grid card-actions">
      <button class="action-main" data-accept="${esc(a.id)}">Aceitar</button>
      <button class="secondary danger-outline" data-reject="${esc(a.id)}">Recusar</button>
      <button class="secondary" data-msg="${esc(a.freelancerId)}" data-name="${esc(a.freelancerName || "")}">Mensagem</button></div>` : ""}
    <div class="row actions card-actions"><button class="secondary" data-service-contract="${esc(a.jobId)}">Ver contrato aceito</button></div>
    ${["pendente", "aceita"].includes(a.status) && !(role === "empresa" && a.status === "pendente")
      ? `<div class="row actions card-actions"><button class="secondary" data-msg="${esc(role === "empresa" ? a.freelancerId : a.companyId)}" data-name="${esc(role === "empresa" ? (a.freelancerName || "") : (a.companyName || ""))}">Mensagem</button></div>` : ""}
  </article>`).join("") || emptyState("inbox", "Nenhuma candidatura ainda", role === "empresa" ? "Quando um freelancer se candidatar, ele aparece aqui." : "Candidate-se a uma vaga para acompanhar aqui.", role === "empresa" ? "publicar" : "vagas", role === "empresa" ? "Publicar vaga" : "Ver vagas")}</div>`;
  panel.querySelectorAll("[data-accept]").forEach((b) => b.onclick = async () => {
    try { await post(`/api/applications/${b.dataset.accept}/accept`); toast("Contrato criado! A taxa foi capturada e a diária segue retida (simulado). Gere o QR em Contratos."); tab = "contratos"; render(); }
    catch (e) { toast(e.message); }
  });
  panel.querySelectorAll("[data-reject]").forEach((b) => b.onclick = () => {
    const application = applications.find((a) => a.id === b.dataset.reject);
    if (application) openRejectModal(application, b);
  });
  bindJobButtons(panel);
}

// Linha do tempo do contrato: Aceito → Check-in → Concluído → Pago.
// Etapa atual destacada, concluídas marcadas, futuras discretas. Estados
// especiais (cancelado/falta/disputa) mantêm a trilha honesta pelo que já
// aconteceu (checkinAt/checkoutAt) e o selo de status explica o resto.
function contractTimeline(c) {
  const steps = ["Aceito", "Check-in", "Concluído", "Pago"];
  let done = 1, current = 1; // aguardando check-in
  if (c.status === "em_execucao") { done = 2; current = 2; }
  if (c.status === "aguardando_confirmacao" || c.status === "em_disputa") { done = 3; current = 3; }
  if (c.status === "concluido") { done = 4; current = -1; }
  if (c.status === "cancelado" || c.status === "falta_registrada") {
    done = c.checkoutAt ? 3 : c.checkinAt ? 2 : 1;
    current = -1;
  }
  const stopped = ["cancelado", "falta_registrada"].includes(c.status);
  const label = `Progresso: ${steps.map((name, i) =>
    `${name} ${i < done ? "concluído" : i === current ? "atual" : "pendente"}`).join(", ")}`;
  return `<ol class="timeline ${stopped ? "stopped" : ""} ${c.status === "em_disputa" ? "dispute" : ""}" aria-label="${label}">
    ${steps.map((name, i) => `<li class="${i < done ? "done" : i === current ? "current" : ""}">
      <span class="tl-dot" aria-hidden="true">${i < done ? icon("check", "ic tiny") : ""}</span>
      <span class="tl-label">${name}</span></li>`).join("")}</ol>`;
}
// Contador regressivo das 48h: calculado do prazo real (confirmDeadlineAt),
// atualiza sem recarregar e limpa o intervalo ao trocar de tela (render()).
let countdownTimer = null;
function formatRemaining(ms) {
  if (ms <= 0) return "prazo vencido";
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${String(mins).padStart(2, "0")}min`;
  if (mins) return `${mins}min`;
  return "menos de 1 min";
}
function bindCountdowns(panel, role) {
  const boxes = panel.querySelectorAll("[data-deadline]");
  if (!boxes.length) return;
  let refreshed = false;
  const tick = () => {
    boxes.forEach((box) => {
      const deadline = new Date(box.dataset.deadline).getTime();
      const start = box.dataset.start ? new Date(box.dataset.start).getTime() : deadline - 48 * 3600000;
      const now = Date.now();
      const remaining = deadline - now;
      const pct = Math.min(100, Math.max(0, ((now - start) / (deadline - start)) * 100));
      const text = box.querySelector(".countdown-text");
      const bar = box.querySelector(".countdown-bar i");
      if (bar) bar.style.width = `${pct.toFixed(1)}%`;
      if (text) text.innerHTML = remaining > 0
        ? (role === "empresa"
          ? `Confirme ou conteste em <strong>${formatRemaining(remaining)}</strong>. Sem resposta, a diária libera automaticamente (simulado) até <strong>${new Date(deadline).toLocaleString("pt-BR")}</strong>.`
          : `Liberação automática em <strong>${formatRemaining(remaining)}</strong> se a empresa não responder (simulado), até <strong>${new Date(deadline).toLocaleString("pt-BR")}</strong>.`)
        : "Prazo de 48h vencido — atualizando o contrato…";
      if (remaining <= 0 && !refreshed) { refreshed = true; setTimeout(render, 800); }
    });
  };
  tick();
  countdownTimer = setInterval(tick, 30000);
}

async function panelContratos(panel, role) {
  const { contracts } = await api("/api/contracts");
  panel.innerHTML = `<div class="grid">${contracts.map((c) => `<article class="card" id="ctr-${esc(c.id)}">
    <div class="badge-row"><span class="badge ${c.status === "concluido" ? "ok" : "warn"}">${esc(statusLabel(c.status))}</span>${role === "freelancer" ? `<span class="badge ok">100% da diária para você</span>` : ""}</div>
    <h3 style="margin-top:10px">${esc(c.jobTitle || "Serviço")}</h3>
    ${role === "empresa"
      ? partyLine(c.freelancerName, c.freelancerPhotoUrl, c.freelancerVerified, c.freelancerRatingAvg, c.freelancerRatingCount)
      : partyLine(c.companyName, c.companyPhotoUrl, c.companyVerified, c.companyRatingAvg, c.companyRatingCount)}
    ${contractTimeline(c)}
    ${c.payment ? `<p class="muted small">${breakdown(c.payment.dailyCents ?? c.payment.amountCents, c.payment.feeCents, c.payment.totalCents)}<br/>
      Escrow (simulado): <strong>${esc(statusLabel(c.payment.status))}</strong>${c.payment.creditAppliedCents ? ` · crédito aplicado ${money(c.payment.creditAppliedCents)}` : ""}${c.payment.refundedCents ? ` · estornado ${money(c.payment.refundedCents)}` : ""}${c.payment.creditGeneratedCents ? ` · crédito gerado ${money(c.payment.creditGeneratedCents)}` : ""}${c.payment.releasedCents ? ` · diária liberada ${money(c.payment.releasedCents)}` : ""}</p>` : ""}
    ${c.checkinAt ? `<p class="muted">Check-in: ${new Date(c.checkinAt).toLocaleString("pt-BR")}</p>` : ""}
    ${c.status === "aguardando_confirmacao" && c.confirmDeadlineAt ? `<div class="notice warn countdown" data-deadline="${esc(c.confirmDeadlineAt)}" data-start="${esc(c.checkoutAt || "")}">
      <span class="countdown-head">${icon("clock", "ic small")}<span class="countdown-text">Calculando o prazo de 48h…</span></span>
      <span class="countdown-bar" aria-hidden="true"><i></i></span></div>` : ""}
    ${c.status === "em_disputa" && c.dispute ? `<div class="msg"><strong>Contestação da empresa:</strong> ${esc(c.dispute.reason)}
      ${c.dispute.response ? `<br/><strong>Resposta do freelancer:</strong> ${esc(c.dispute.response)}` : "<br/><span class=\"muted\">Aguardando resposta do freelancer.</span>"}
      <br/><span class="muted small">Pagamento congelado. Saídas: empresa retira a contestação (libera a diária) ou freelancer aceita o estorno (diária volta, taxa vira crédito).</span></div>` : ""}
    ${c.status === "cancelado" ? `<p class="muted">Cancelado antes do check-in${c.cancelReason ? `: ${esc(c.cancelReason)}` : ""}. Diária estornada e taxa em crédito (simulado).</p>` : ""}
    ${c.status === "falta_registrada" ? `<p class="muted">Falta registrada. Diária estornada e taxa em crédito (simulado).</p>` : ""}
    ${role === "empresa" && c.status === "aguardando_confirmacao" ? `<label for="dispute-${esc(c.id)}">Motivo da contestação (se for contestar)</label>
      <textarea id="dispute-${esc(c.id)}" maxlength="1000" placeholder="Ex.: serviço incompleto, faltou testar os pontos de rede."></textarea>` : ""}
    ${role === "freelancer" && c.status === "em_disputa" ? `<label for="dispute-resp-${esc(c.id)}">Sua resposta à contestação</label>
      <textarea id="dispute-resp-${esc(c.id)}" maxlength="1000" placeholder="Explique sua versão com fatos."></textarea>` : ""}
    <div class="actions-grid card-actions">
      ${role === "empresa" && c.status === "aguardando_checkin" ? `<button data-qr="${esc(c.id)}">Gerar QR de check-in</button>
        <button class="secondary" data-noshow="${esc(c.id)}">Registrar falta do freelancer</button>` : ""}
      ${c.status === "aguardando_checkin" ? `<button class="secondary" data-cancel-contract="${esc(c.id)}">Cancelar contrato</button>` : ""}
      ${role === "freelancer" && c.status === "em_execucao" ? `<button data-checkout="${esc(c.id)}">Marcar serviço como concluído</button>` : ""}
      ${role === "empresa" && c.status === "em_execucao" ? `<button data-complete="${esc(c.id)}">Confirmar conclusão e liberar diária</button>` : ""}
      ${role === "empresa" && c.status === "aguardando_confirmacao" ? `<button data-complete="${esc(c.id)}">Confirmar e liberar diária integral</button>
        <button class="secondary" data-dispute="${esc(c.id)}">Contestar (congelar pagamento)</button>` : ""}
      ${role === "empresa" && c.status === "em_disputa" ? `<button data-dispute-withdraw="${esc(c.id)}">Retirar contestação e liberar</button>` : ""}
      ${role === "freelancer" && c.status === "em_disputa" ? `<button data-dispute-respond="${esc(c.id)}">Responder contestação</button>
        <button class="secondary" data-dispute-refund="${esc(c.id)}">Aceitar estorno</button>` : ""}
      <button class="secondary" data-service-contract="${esc(c.jobId)}">Ver contrato aceito</button>
    </div><div class="qrbox" id="qr-${esc(c.id)}"></div></article>`).join("")
    || emptyState("doc", "Nenhum contrato ainda", role === "empresa" ? "Aceite uma candidatura para criar o primeiro contrato." : "Candidate-se a uma vaga para começar.", role === "empresa" ? "candidaturas" : "vagas", role === "empresa" ? "Ver candidaturas" : "Ver vagas")}</div>
    ${role === "freelancer" ? `<div class="card" style="margin-top:18px;max-width:640px"><h3>Check-in por QR code</h3>
      <p class="muted">Na empresa, escaneie o QR exibido por ela. Neste protótipo web, cole o código do QR
      (ou use a câmera, se o navegador suportar leitura de código de barras).</p>
      <label for="checkinToken">Código de check-in (começa com MF-)</label><textarea id="checkinToken" maxlength="2048" placeholder="Cole aqui o código MF-…"></textarea>
      <div class="row" style="margin-top:12px"><button id="checkinBtn">Confirmar chegada e iniciar serviço</button>
      <button class="secondary" id="cameraBtn">Usar câmera</button>
      <button class="secondary" id="cameraStopBtn" style="display:none">Desligar câmera</button></div>
      <video id="cam" playsinline style="width:100%;border-radius:12px;margin-top:12px;display:none"></video></div>` : ""}`;

  bindCountdowns(panel, role);
  bindServiceContractButtons(panel);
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

async function panelCarteira(panel, role) {
  const [wallet, finance] = await Promise.all([api("/api/wallet"), api("/api/finance")]);
  const b = wallet.balances;
  const signed = (cents) => `${cents < 0 ? "− " : "+ "}${money(Math.abs(cents))}`;
  const cards = [
    ["Disponível", b.availableCents, role === "freelancer" ? "100% da diária liberada" : ""],
    ["Retido", b.heldCents, `${b.heldCount} contrato(s)`],
    ...(role === "empresa" ? [
      ["Aguardando pagamento", b.pendingPaymentCents, `${b.pendingPaymentCount} vaga(s)`],
      ["Crédito p/ vagas", b.creditBalanceCents, "não sacável"],
    ] : []),
    ...(b.disputeCents ? [["Em disputa", b.disputeCents, "congelado"]] : []),
    ["Já sacado", b.withdrawnCents, "simulado"],
  ];
  panel.innerHTML = `<div class="row spread"><h2>Carteira</h2><span class="badge warn">simulação · sem Pix real</span></div>
  <div class="stats wallet-stats">
    ${cards.map(([label, value, note]) => `<div class="card stat"><span class="muted">${label}</span><b>${money(value)}</b>${note ? `<span class="muted small">${note}</span>` : ""}</div>`).join("")}
  </div>
  <div class="wallet-grid">
    <section class="card form-card" aria-labelledby="withdrawTitle">
      <h3 id="withdrawTitle">Sacar saldo</h3>
      <p class="muted small">Saque <strong>simulado</strong>. Em produção, a chave Pix precisa ser do titular verificado (KYC).</p>
      <label for="wAmount">Valor (R$)</label>
      <input id="wAmount" inputmode="numeric" autocomplete="off" placeholder="0,00" ${b.availableCents ? "" : "disabled"} />
      <label for="wPix">Chave Pix</label>
      <input id="wPix" autocomplete="off" maxlength="140" placeholder="E-mail, telefone, CPF/CNPJ ou aleatória" ${b.availableCents ? "" : "disabled"} />
      <p class="muted small">Telefone com DDD, ex.: (11) 98765-4321. A chave precisa ser sua.</p>
      <p class="muted small" id="wSummary" aria-live="polite">${b.availableCents ? `Disponível: ${money(b.availableCents)}.` : "Sem saldo disponível para saque."}</p>
      <button id="withdrawBtn" ${b.availableCents ? "" : "disabled"}>Confirmar saque simulado</button>
    </section>
    <section class="card" aria-labelledby="txTitle">
      <h3 id="txTitle">Extrato</h3>
      <div class="tx-list">
      ${wallet.transactions.map((t) => `<div class="tx">
        <div class="tx-main"><strong class="clamp1" title="${esc(t.label)}">${esc(t.label)}</strong>
        <span class="muted small clamp1" title="${esc(t.jobTitle || "")}">${t.jobTitle ? esc(t.jobTitle) + " · " : ""}${new Date(t.at).toLocaleString("pt-BR")}</span></div>
        <strong class="${t.amountCents < 0 ? "neg" : "pos"}">${signed(t.amountCents)}</strong></div>`).join("")
        || `<div class="empty compact">${emptyArt("wallet")}<p>Nenhuma movimentação ainda.</p></div>`}
      </div>
    </section>
  </div>
  ${wallet.withdrawals.length ? `<h3 class="section-title">Saques</h3>
    <div class="grid">${wallet.withdrawals.map((w) => `<article class="card">
      <span class="badge ok">Concluído (simulação)</span>
      <p class="price">${money(w.amountCents)}</p>
      <p class="muted small">Pix ${esc(w.pixKeyType)} ${esc(w.pixKeyMasked)} · ${new Date(w.createdAt).toLocaleString("pt-BR")}</p>
    </article>`).join("")}</div>` : ""}
  <h3 class="section-title">Contratos e retenções</h3>
  <div class="grid">${finance.payments.map((pay) => `<article class="card hover">
    <span class="badge ${pay.status.startsWith("liberado") ? "ok" : pay.status === "cancelado_sem_cobranca" ? "bad" : "warn"}">${esc(statusLabel(pay.status))}</span>
    <h3 class="clamp2" title="${esc(pay.jobTitle || "Serviço")}">${esc(pay.jobTitle || "Serviço")}</h3>
    <p class="muted clamp1">${role === "empresa" ? `Para: ${esc(pay.freelancerName || "—")}` : `De: ${esc(pay.companyName || "—")}`}</p>
    <span class="price">${role === "freelancer" ? `Você recebe ${money(pay.dailyCents ?? pay.amountCents)}` : money(pay.dailyCents ?? pay.amountCents)} <span class="muted small">${role === "freelancer" ? "· 100% da diária" : "diária do freelancer"}</span></span>
    <p class="muted small">${breakdown(pay.dailyCents ?? pay.amountCents, pay.feeCents, pay.totalCents)}</p>
  </article>`).join("") || emptyState("wallet", "Nada por aqui ainda", "Contratos e retenções aparecem aqui.", role === "empresa" ? "publicar" : "vagas", role === "empresa" ? "Publicar vaga" : "Ver vagas")}</div>`;
  const amountEl = document.getElementById("wAmount");
  const pixEl = document.getElementById("wPix");
  const summary = document.getElementById("wSummary");
  const updateSummary = () => {
    const cents = parseMoneyToCents(amountEl.value);
    summary.textContent = cents > 0
      ? `Você saca ${money(cents)} (simulado)${pixEl.value.trim() ? ` para a chave informada` : ""}. Restam ${money(Math.max(0, b.availableCents - cents))}.`
      : `Disponível: ${money(b.availableCents)}.`;
  };
  amountEl?.addEventListener("input", () => { applyMask(amountEl, formatMoneyInput); updateSummary(); });
  pixEl?.addEventListener("input", () => { applyMask(pixEl, formatPixKeyInput); updateSummary(); });
  const withdrawValidators = [
    [amountEl, (v) => {
      const cents = parseMoneyToCents(v);
      if (!cents) return "Informe um valor maior que zero.";
      if (cents > b.availableCents) return `Acima do saldo disponível (${money(b.availableCents)}).`;
      return "";
    }],
    [pixEl, (v) => !v.trim() ? "Informe a chave Pix."
      : pixKeyKind(v) ? "" : "Chave Pix inválida. Use e-mail, telefone com DDD, CPF/CNPJ ou chave aleatória."],
  ];
  withdrawValidators.forEach(([input, validate]) => bindValidation(input, validate));
  document.getElementById("withdrawBtn")?.addEventListener("click", async () => {
    if (!validateAll(withdrawValidators)) return;
    const amountCents = parseMoneyToCents(amountEl.value);
    const pixKey = pixEl.value.trim();
    if (!confirm(`Confirmar saque simulado de ${money(amountCents)}?\nNenhum Pix real será enviado.`)) return;
    try {
      await post("/api/wallet/withdraw", { amountCents, pixKey });
      toast("Saque simulado concluído e registrado no extrato.");
      render();
    } catch (e) { toast(e.message); }
  });
}

async function panelNotificacoes(panel) {
  const { notifications } = await api("/api/notifications");
  panel.innerHTML = `<div class="row spread"><h2>Avisos</h2>
    ${notifications.length ? `<button class="secondary" id="markAllRead">Marcar todas como lidas</button>` : ""}</div>
    ${notifications.map((n) => `<div class="notif unread"><span class="nic" aria-hidden="true">${icon("bell")}</span>
      <div class="notif-main"><strong>${esc(n.title)}</strong><span class="muted clamp2">${esc(n.detail)}</span></div>
      <span class="notif-actions"><button class="secondary" data-open="${esc(n.id)}" data-goto="${esc(n.tab)}">Abrir</button>
      <button class="ghost" data-read="${esc(n.id)}">Marcar lida</button></span></div>`).join("")
      || emptyState("bell", "Tudo em dia", "Nenhum aviso pendente por aqui.")}`;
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
    <div class="stats"><div class="card stat"><span class="muted">Sua média</span><b>${avg || "—"}</b>
      <span class="muted small">${received.length} avaliação(ões) recebida(s)</span></div>
      <div class="card stat"><span class="muted">Avaliações feitas</span><b>${given.length}</b>
      <span class="muted small">${pending.length} aguardando você</span></div></div>
    ${pending.length ? `<h3 style="margin:20px 0 12px">Avaliar serviços concluídos</h3>
      <div class="grid">${pending.map((c) => `<article class="card">
        <h3>${esc(c.jobTitle || "Serviço")}</h3>
        <p class="muted">Como foi trabalhar com ${esc(c.counterpartName || "a outra parte")}?</p>
        <div class="stars" role="radiogroup" aria-label="Nota de 1 a 5 estrelas" data-stars="${esc(c.contractId)}">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} estrela(s)">★</button>`).join("")}</div>
        <label for="rev-${esc(c.contractId)}">Comentário (opcional)</label>
        <textarea id="rev-${esc(c.contractId)}" maxlength="500" placeholder="Pontualidade, qualidade, comunicação…"></textarea>
        <button data-review="${esc(c.contractId)}" style="margin-top:12px">Enviar avaliação</button>
      </article>`).join("")}</div>` : ""}
    <h3 style="margin:24px 0 12px">Recebidas</h3>
    <div class="grid">${received.map((r) => `<article class="card hover">${starsHtml(r.rating)}
      <h3 style="margin-top:8px">${esc(r.jobTitle || "Serviço")}</h3>
      <p>${esc(r.comment || "Sem comentário.")}</p>
      <p class="muted small">De ${esc(r.fromName || "")} · ${new Date(r.createdAt).toLocaleDateString("pt-BR")}</p></article>`).join("")
      || emptyState("star", "Nenhuma avaliação recebida", "Conclua um serviço para começar sua reputação.")}</div>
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
    <div class="card"><div class="dashhead">${avatarHtml(user.name, user.photoDataUrl, "big")}
      <div><h3 style="font-size:20px">${esc(user.name)}</h3>
      <span class="badge ${role === "empresa" ? "" : "teal"}">${role === "empresa" ? "Empresa" : "Freelancer"}</span>
      ${verifiedBadge(user.verified)}
      ${stats.ratingAvg ? ` <span class="rating">★ ${String(stats.ratingAvg).replace(".", ",")}</span> <span class="muted small">(${stats.ratingCount} avaliação(ões))</span>` : ` <span class="muted small">Sem avaliações ainda</span>`}
      </div></div>
      <div class="photo-actions">
        <label class="btn secondary file-btn" for="photoInput">${user.photoDataUrl ? "Trocar foto" : "Enviar foto"}</label>
        <input id="photoInput" type="file" accept="image/jpeg,image/png,image/webp" hidden />
        ${user.photoDataUrl ? `<button class="ghost danger-outline" id="photoRemove" type="button">Remover foto</button>` : ""}
        <span class="muted small">JPG, PNG ou WebP. A imagem é reduzida no aparelho antes de salvar; sem foto, mostramos suas iniciais.</span>
      </div>
      <dl class="kv">
        <dt>E-mail</dt><dd>${esc(user.email)}</dd>
        <dt>Documento</dt><dd>${esc(user.documentType || "")} ${esc(user.documentMasked || "")} <span class="muted small">(mascarado)</span></dd>
        <dt>Conta</dt><dd>${user.email.endsWith("@demo.com") ? "Demonstração" : DEMO ? "Criada nesta demo (dados só neste navegador)" : "Criada neste protótipo (dados em memória no servidor)"}</dd>
      </dl>
      <p class="muted small">O documento completo nunca é exibido para outros usuários. Em produção: KYC, verificação de e-mail/telefone e 2FA.</p></div>
    <div class="card"><h3>Sua atividade</h3>
      <div class="mini-stats profile-stats">
        <div class="mini-stat flat"><span class="muted">${role === "empresa" ? "Vagas" : "Vagas abertas"}</span><b>${stats.jobs}</b></div>
        <div class="mini-stat flat"><span class="muted">Candidaturas</span><b>${stats.applications}</b></div>
        <div class="mini-stat flat"><span class="muted">Contratos</span><b>${stats.contractsActive}</b></div>
        <div class="mini-stat flat"><span class="muted">Concluídos</span><b>${stats.contractsDone}</b></div>
      </div>
      <dl class="kv">
        <dt>Retido</dt><dd>${money(stats.heldCents)} <span class="muted small">(simulado)</span></dd>
        <dt>Diária liberada</dt><dd>${money(stats.releasedCents)} <span class="muted small">(simulado)</span></dd>
        ${role === "empresa" ? `<dt>Crédito</dt><dd>${money(stats.creditBalanceCents || 0)} <span class="muted small">abate a próxima vaga</span></dd>` : ""}
        ${role === "freelancer" ? `<dt>Faltas</dt><dd>${stats.noShows || 0}</dd>` : ""}
      </dl></div>
    <div class="card"><h3>Atalhos</h3>
      <nav class="shortcut-list" aria-label="Todas as áreas">
        ${TABS[role].filter(([id]) => id !== "perfil").map(([id, label]) =>
          `<button data-goto="${esc(id)}"><span>${label}</span><span aria-hidden="true">›</span></button>`).join("")}
      </nav></div>
    <div class="card"><h3>Segurança</h3>
      <ul class="clean muted">
        <li>${role === "empresa" ? "Empresa só com CNPJ" : "Freelancer com CPF ou CNPJ"}.</li>
        <li>Documento mascarado; check-in MF- de uso único (5 min).</li>
        <li>${DEMO ? "Demo: dados só neste navegador." : "Protótipo: dados em memória."} Não use dados reais.</li>
      </ul></div>
  </div>`;
  panel.querySelectorAll("[data-goto]").forEach((b) => b.onclick = () => { tab = b.dataset.goto; render(); window.scrollTo({ top: 0 }); });
  const savePhoto = async (photoDataUrl, successText) => {
    const { user: updated } = await post("/api/profile/photo", { photoDataUrl });
    session.user = { ...session.user, photoDataUrl: updated.photoDataUrl || null };
    localStorage.setItem("session", JSON.stringify(session));
    toast(successText);
    render();
  };
  document.getElementById("photoInput")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const photoDataUrl = await resizePhoto(file);
      await savePhoto(photoDataUrl, "Foto de perfil atualizada.");
    } catch (err) { toast(err.message); }
  });
  document.getElementById("photoRemove")?.addEventListener("click", async () => {
    if (!confirm("Remover a foto de perfil? Suas iniciais voltam a aparecer.")) return;
    try { await savePhoto(null, "Foto removida."); } catch (err) { toast(err.message); }
  });
}

// Redimensiona a foto no cliente: recorte quadrado central, máx. 256px, JPEG.
// Valida tipo/tamanho antes; o servidor valida de novo (mime/tamanho/assinatura).
async function resizePhoto(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Use uma imagem JPG, PNG ou WebP.");
  if (file.size > 8 * 1024 * 1024) throw new Error("Imagem muito grande. Envie uma foto menor.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Não foi possível ler essa imagem."));
      image.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("Não foi possível ler essa imagem.");
    for (const [size, quality] of [[256, 0.85], [192, 0.8], [160, 0.75]]) {
      const canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= 260000) return dataUrl;
    }
    throw new Error("Foto muito grande mesmo reduzida. Tente outra imagem.");
  } finally { URL.revokeObjectURL(url); }
}

async function panelMensagens(panel) {
  const { messages } = await api("/api/messages");
  const unreadIds = new Set(messages.filter((m) => m.toId === session.user.id && !m.readAt).map((m) => m.id));
  if (unreadIds.size) await post("/api/messages/read").catch(() => {});
  const targetRaw = readStored("msgTo");
  const target = targetRaw && typeof targetRaw.id === "string" && typeof targetRaw.name === "string" ? targetRaw : null;
  panel.innerHTML = `<div class="card chat-card"><h2>Mensagens${unreadIds.size ? ` <span class="badge">${unreadIds.size} nova(s)</span>` : ""}</h2>
    <div class="chat-list">
    ${messages.map((m) => `<div class="bubble ${m.fromId === session.user.id ? "mine" : ""}">
      <span class="bubble-meta">${avatarHtml(m.fromName || session.user.name, m.fromPhotoUrl, "tiny")}<strong>${m.fromId === session.user.id ? "Você" : esc(m.fromName || "")}</strong>${unreadIds.has(m.id) ? ` <span class="badge teal">nova</span>` : ""}
      <span class="muted">· ${new Date(m.createdAt).toLocaleString("pt-BR")}</span></span>
      <span class="bubble-body">${esc(m.body)}</span>
      ${m.fromId !== session.user.id ? `<button class="ghost bubble-reply" data-reply="${esc(m.fromId)}" data-name="${esc(m.fromName || "")}">Responder</button>` : ""}</div>`).join("")
      || emptyState("chat", "Nenhuma mensagem ainda", "Candidate-se a uma vaga e toque em Mensagem na candidatura.")}
    </div>
    <div class="composer">
      <label for="msgBody">Enviar para ${target ? esc(target.name) : "…"}</label>
      <textarea id="msgBody" maxlength="2000" placeholder="Escreva sua mensagem"></textarea>
      <button id="sendMsg" ${target ? "" : "disabled"}>Enviar mensagem</button>
      <p class="muted small">Mantenha conversa e pagamento dentro do Meu Free. Nunca pague taxa por fora nem compartilhe código de check-in.</p>
      ${target ? "" : `<p class="muted small">Toque em “Mensagem” numa candidatura para escolher o destinatário.</p>`}
    </div></div>`;
  panel.querySelectorAll("[data-reply]").forEach((b) => b.onclick = () => {
    localStorage.setItem("msgTo", JSON.stringify({ id: b.dataset.reply, name: b.dataset.name })); render();
  });
  document.getElementById("sendMsg")?.addEventListener("click", async () => {
    try { await post("/api/messages", { toUserId: target.id, body: document.getElementById("msgBody").value }); toast("Mensagem enviada!"); render(); }
    catch (e) { toast(e.message); }
  });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-empty-goto]");
  if (!b || !session) return;
  tab = b.dataset.emptyGoto; render(); window.scrollTo({ top: 0 });
});
function render() {
  // App interno desligado por flag: sem backend em produção, nada de
  // login/cadastro exposto. A página oficial é frontend/launch.js.
  if (!DEMO && !CONFIG.features?.appInterno) {
    topNav.innerHTML = `<span class="badge teal">Lançamento em ${esc(CONFIG.city || "Maringá")}/${esc(CONFIG.state || "PR")}</span>`;
    app.innerHTML = `<div class="card empty"><h2>Em breve em ${esc(CONFIG.city || "Maringá")}/${esc(CONFIG.state || "PR")}</h2>
      <p>Estamos preparando o lançamento. Fale com a gente pelo WhatsApp
      <a href="https://wa.me/${esc(String(CONFIG.contacts?.whatsappNumber || "").replace(/\D/g, ""))}" target="_blank" rel="noopener">${esc(CONFIG.contacts?.whatsappDisplay || "")}</a>
      ou pelo e-mail <a href="mailto:${esc(CONFIG.contacts?.email || "")}">${esc(CONFIG.contacts?.email || "")}</a>.</p></div>`;
    return;
  }
  stopCamera();
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  document.body.classList.remove("paying");
  document.body.classList.toggle("logged-in", Boolean(session));
  renderNav(); session ? viewDashboard() : viewAuth();
}
render();

