// Validação de documentos brasileiros (dígitos verificadores).
// IMPORTANTE: validar o checksum NÃO prova que o documento existe nem pertence
// à pessoa. Em produção, combine com consulta oficial (Receita/Serpro ou
// provedor KYC) + verificação de identidade (documento + selfie/liveness).
export const onlyDigits = (v = "") => String(v).replace(/\D/g, "");

export function isValidCPF(input) {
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

export function isValidCNPJ(input) {
  const cnpj = onlyDigits(input);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len) => {
    let sum = 0, weight = len - 7;
    for (let i = 0; i < len; i++) {
      sum += Number(cnpj[i]) * weight--;
      if (weight < 2) weight = 9;
    }
    const rest = sum % 11;
    return (rest < 2 ? 0 : 11 - rest) === Number(cnpj[len]);
  };
  return calc(12) && calc(13);
}

/** Empresa: somente CNPJ. Freelancer: CPF ou CNPJ (MEI/empresa individual). */
export function validateDocumentForRole(role, document) {
  const digits = onlyDigits(document);
  if (role === "empresa") return isValidCNPJ(digits) ? { ok: true, type: "CNPJ", digits } : { ok: false, error: "Empresa deve informar um CNPJ válido." };
  if (role === "freelancer") {
    if (isValidCPF(digits)) return { ok: true, type: "CPF", digits };
    if (isValidCNPJ(digits)) return { ok: true, type: "CNPJ", digits };
    return { ok: false, error: "Freelancer deve informar um CPF ou CNPJ válido." };
  }
  return { ok: false, error: "Tipo de conta inválido." };
}

export const isEmail = (v = "") => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());
export const strongPassword = (v = "") =>
  typeof v === "string" && v.length >= 10 && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v);

/**
 * Formato básico de chave Pix (e-mail, telefone BR, CPF/CNPJ com checksum ou
 * chave aleatória UUID). NÃO prova titularidade: em produção a chave precisa
 * ser do titular verificado (KYC) e confirmada pelo PSP.
 */
export function pixKeyType(input) {
  const raw = String(input || "").trim();
  if (!raw || raw.length > 140) return null;
  if (isEmail(raw)) return "email";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return "aleatoria";
  const digits = onlyDigits(raw);
  if (digits.length === 11 && isValidCPF(digits)) return "cpf";
  if (digits.length === 14 && isValidCNPJ(digits)) return "cnpj";
  // Telefone: +55 + DDD + 8/9 dígitos (celular com 9). Sem +55 também aceito.
  const phone = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (/^[1-9][0-9]9[0-9]{8}$/.test(phone) || /^[1-9][0-9][2-5][0-9]{7}$/.test(phone)) return "telefone";
  return null;
}
export const maskPixKey = (key) => {
  const raw = String(key || "").trim();
  if (raw.includes("@")) { const [a, b] = raw.split("@"); return `${a.slice(0, 2)}***@${b}`; }
  const d = onlyDigits(raw);
  if (d.length >= 8) return `***${d.slice(-4)}`;
  return raw.length > 8 ? `${raw.slice(0, 4)}***${raw.slice(-4)}` : "***";
};
