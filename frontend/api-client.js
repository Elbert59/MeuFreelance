// Cliente de API isolado do restante da interface.
//
// O app interno (frontend/app.js) só fala com o backend por aqui. A página
// oficial de lançamento nem carrega este arquivo: sem backend em produção,
// nenhuma chamada de rede acontece a partir dela.
//
// Segurança: a base da API vem só da configuração (frontend/config.js),
// nunca de armazenamento local ou da URL. Só são aceitas origem HTTPS ou
// http://localhost para desenvolvimento — um valor adulterado não aponta
// token/senha para servidor de terceiro.
(function () {
  function validBase(raw) {
    const base = String(raw || "").trim().replace(/\/+$/, "");
    if (!base) return "";
    if (/^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(base)) return base;
    if (/^https:\/\/[a-z0-9.-]+(?::\d{2,5})?$/i.test(base)) return base;
    return "";
  }
  function createClient({ apiBaseUrl = "", getToken = () => null, allowRelative = false } = {}) {
    const base = validBase(apiBaseUrl);
    async function request(path, options = {}) {
      if (!base && !allowRelative) {
        throw new Error("Backend ainda não conectado. Fale com a gente pelos contatos oficiais.");
      }
      const token = getToken();
      const res = await fetch(`${base}${path}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro ${res.status}.${base ? ` A API está rodando em ${base}?` : ""}`);
      }
      return data;
    }
    const post = (path, body) => request(path, { method: "POST", body: JSON.stringify(body || {}) });
    return { request, post, base };
  }
  window.MeuFreeApi = { createClient, validBase };
})();
