// Configuração única do Meu Free.
//
// Página oficial atual: lançamento em Maringá/PR, ainda SEM backend em
// produção. Por isso apiBaseUrl fica vazia e cadastro/pagamentos/app interno
// ficam desligados: a página capta interesse pelos contatos oficiais e não
// coleta documento, senha nem pagamento.
//
// Para ligar o backend depois (ver README, "Como ligar o backend"):
//   1. apiBaseUrl: origem HTTPS da API (ex.: "https://api.meufree.com.br");
//   2. mode: "app";
//   3. features.cadastro/pagamentos/appInterno: true, só com backend, PSP e
//      KYC reais no ar;
//   4. incluir a origem da API no connect-src da CSP (frontend/index.html,
//      frontend/app.html e scripts/build-official.mjs);
//   5. servir frontend/app.html (app interno) em vez da página de lançamento.
// Nunca coloque segredo aqui: este arquivo é público.
(function () {
  const base = {
    mode: "lancamento", // "lancamento" | "app"
    apiBaseUrl: "",
    city: "Maringá",
    state: "PR",
    contacts: {
      whatsappNumber: "5544988553012",
      whatsappDisplay: "(44) 98855-3012",
      email: "elbertfigueiredo59@gmail.com",
    },
    features: {
      cadastro: false,
      pagamentos: false,
      appInterno: false,
    },
  };
  // Override só para desenvolvimento local do app interno (frontend/app.html).
  // A página oficial não define override nenhum.
  const override = window.__MEU_FREE_CONFIG_OVERRIDE__ || {};
  window.MEU_FREE_CONFIG = {
    ...base,
    ...override,
    contacts: { ...base.contacts, ...(override.contacts || {}) },
    features: { ...base.features, ...(override.features || {}) },
  };
})();
