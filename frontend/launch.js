// Página oficial de lançamento do Meu Free (Maringá/PR).
//
// Ainda não há backend em produção: esta página NÃO cadastra, NÃO coleta
// documento/senha e NÃO movimenta pagamento. Ela apresenta o produto e capta
// interesse pelos contatos oficiais. O formulário abaixo só monta a mensagem
// e abre o WhatsApp do visitante — nada é enviado para servidor nenhum.
//
// Quando o backend subir, quem assume é o app interno (frontend/app.html +
// frontend/app.js), ligado pela configuração em frontend/config.js.
(function () {
  const config = window.MEU_FREE_CONFIG || {};
  const city = config.city || "Maringá";
  const state = config.state || "PR";
  const contacts = config.contacts || {};
  const whatsapp = String(contacts.whatsappNumber || "5544988553012").replace(/\D/g, "");
  const email = contacts.email || "elbertfigueiredo59@gmail.com";
  const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const waLink = (text) => `https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}`;
  const empresaMsg = `Olá! Tenho uma empresa em ${city}/${state} e quero entrar para a lista de interesse do Meu Free para contratar freelancers no lançamento.`;
  const freelancerMsg = `Olá! Sou freelancer em ${city}/${state} e quero entrar para a lista de interesse do Meu Free para trabalhar no lançamento.`;

  const topNav = document.getElementById("topNav");
  if (topNav) {
    topNav.innerHTML = `<span class="badge teal">Lançamento em ${esc(city)}/${esc(state)}</span>`;
  }

  const app = document.getElementById("app");
  app.innerHTML = `
  <section class="hero">
    <div class="hero-copy">
      <span class="badge teal">Freelancer recebe 100% da diária</span>
      <h1>Contrate freelancers com <span class="grad">segurança</span>.</h1>
      <p class="lead">O Meu Free está chegando a <strong>${esc(city)}/${esc(state)}</strong>.
        Taxa de 10% só da empresa, por cima da diária — o freelancer recebe a diária integral.</p>
      <div class="hero-ctas">
        <a class="btn-link" href="${waLink(empresaMsg)}" target="_blank" rel="noopener">Quero contratar</a>
        <a class="btn-link secondary" href="${waLink(freelancerMsg)}" target="_blank" rel="noopener">Quero trabalhar</a>
      </div>
      <div class="trust" aria-label="Como o modelo foi desenhado">
        <div><b>R$ 100 → R$ 100</b><small>diária integral</small></div>
        <div><b>10%</b><small>taxa só da empresa</small></div>
        <div><b>${esc(city)}/${esc(state)}</b><small>cidade de lançamento</small></div>
      </div>
      <ol class="steps" aria-label="Como vai funcionar">
        <li class="step"><b>1</b><strong>Publique</strong><span>Empresa com CNPJ</span></li>
        <li class="step"><b>2</b><strong>Pague</strong><span>Diária + taxa</span></li>
        <li class="step"><b>3</b><strong>Check-in</strong><span>QR de uso único</span></li>
        <li class="step"><b>4</b><strong>Receba</strong><span>Diária integral</span></li>
      </ol>
      <p class="muted small launch-note">Estamos preparando o lançamento em ${esc(city)}. Entre para a
        lista de interesse e avisamos você quando abrir — sem compromisso.</p>
    </div>
    <div class="card auth-card" id="interesse">
      <h2>Lista de interesse</h2>
      <p class="muted small">Conte quem você é e o que procura. O botão abre o seu WhatsApp
        com a mensagem pronta — nada é enviado para servidor nenhum.</p>
      <label>Você é</label>
      <div class="seg" role="group" aria-label="Tipo de interesse">
        <button type="button" data-perfil="empresa">Empresa</button>
        <button type="button" data-perfil="freelancer" class="active">Freelancer</button>
      </div>
      <label for="fNome">Seu nome ou empresa (opcional)</label>
      <input id="fNome" autocomplete="name" maxlength="120" placeholder="Como podemos te chamar?" />
      <label for="fArea" id="fAreaLabel">Área em que você trabalha (opcional)</label>
      <input id="fArea" maxlength="120" placeholder="Ex.: garçom, limpeza, eventos, entregas" />
      <div class="row" style="margin-top:16px">
        <a class="btn-link" id="waSend" style="flex:1" href="${waLink(freelancerMsg)}"
          target="_blank" rel="noopener">Entrar pelo WhatsApp</a>
      </div>
      <p class="muted small" style="margin-top:12px">Prefere e-mail?
        <a href="mailto:${esc(email)}?subject=${encodeURIComponent(`Lista de interesse Meu Free — ${city}/${state}`)}">${esc(email)}</a></p>
    </div>
  </section>
  <section class="launch-grid" aria-label="Diferenciais">
    <div class="card">
      <h3>Diária integral para o freelancer</h3>
      <p>A taxa de 10% é só da empresa, por cima da diária. Diária de R$ 100:
        a empresa paga R$ 110 e o freelancer recebe os R$ 100.</p>
    </div>
    <div class="card">
      <h3>Contrato claro dos dois lados</h3>
      <p>Empresa e freelancer aceitam o mesmo contrato de prestação de serviço,
        com as regras de cancelamento, falta, estorno e prazos por escrito.</p>
    </div>
    <div class="card">
      <h3>Check-in por QR</h3>
      <p>A chegada ao serviço é registrada por código de uso único, para os dois
        lados saberem que o trabalho começou.</p>
    </div>
    <div class="card">
      <h3>Feito para ${esc(city)}</h3>
      <p>O lançamento começa em ${esc(city)}/${esc(state)}, com empresas e freelancers
        da cidade. Quem entrar na lista de interesse fica sabendo primeiro.</p>
    </div>
  </section>`;

  let perfil = "freelancer";
  const nomeEl = document.getElementById("fNome");
  const areaEl = document.getElementById("fArea");
  const areaLabel = document.getElementById("fAreaLabel");
  const sendEl = document.getElementById("waSend");
  function refreshLink() {
    const nome = nomeEl.value.trim();
    const area = areaEl.value.trim();
    const base = perfil === "empresa" ? empresaMsg : freelancerMsg;
    const extra = [
      nome ? `Meu nome/empresa: ${nome}.` : "",
      area ? (perfil === "empresa" ? `Preciso de freelancers para: ${area}.` : `Minha área: ${area}.`) : "",
    ].filter(Boolean).join(" ");
    sendEl.href = waLink(extra ? `${base} ${extra}` : base);
  }
  app.querySelectorAll("[data-perfil]").forEach((b) => {
    b.addEventListener("click", () => {
      perfil = b.dataset.perfil;
      app.querySelectorAll("[data-perfil]").forEach((x) =>
        x.classList.toggle("active", x === b));
      areaLabel.textContent = perfil === "empresa"
        ? "Para que serviço você contrata? (opcional)"
        : "Área em que você trabalha (opcional)";
      areaEl.placeholder = perfil === "empresa"
        ? "Ex.: garçons para eventos, limpeza, entregas"
        : "Ex.: garçom, limpeza, eventos, entregas";
      refreshLink();
    });
  });
  nomeEl.addEventListener("input", refreshLink);
  areaEl.addEventListener("input", refreshLink);
  refreshLink();
})();
