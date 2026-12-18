// Validação de documentos brasileiros (dígitos verificadores).
// IMPORTANTE: validar o checksum NÃO prova que o documento existe nem pertence
// à pessoa. Em produção, combine com consulta oficial (Receita/Serpro ou
// provedor KYC) + verificação de identidade (documento + selfie/liveness).
export const onlyDigits = (v = "") => String(v).replace(/\D/g, "");

// Campo de texto estrito: exige string, limita tamanho e remove caracteres de
// controle (quebra de linha/tab só onde multiline=true). Retorna o texto limpo
// ou null se inválido — tipo inesperado (objeto/array/número) nunca vira
// "[object Object]" gravado no estado nem texto gigante para abusar da API.
export function textField(value, { min = 1, max = 500, multiline = false } = {}) {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
                                        : /[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.length >= min && cleaned.length <= max ? cleaned : null;
}

export function isValidCPF(input) {
  if (typeof input !== "string" || input.length > 32) return false;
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
  if (typeof input !== "string" || input.length > 32) return false;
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

export const isEmail = (v = "") =>
  typeof v === "string" && v.trim().length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
// Máximo de 128: senha gigante é vetor de DoS no hash (scrypt) e não aumenta
// a segurança real além disso.
export const strongPassword = (v = "") =>
  typeof v === "string" && v.length >= 10 && v.length <= 128 && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v);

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
/**
 * Foto de perfil (data URL). O cliente redimensiona para ~256px antes de
 * enviar; aqui o servidor é a autoridade: só JPEG/PNG/WebP, base64 válido,
 * tamanho decodificado limitado e assinatura (magic bytes) conferindo com o
 * mime declarado — extensão/mime forjados são recusados. Produção: storage de
 * objetos + antivírus + reencode no servidor, nunca data URL no banco.
 */
export const MAX_PHOTO_BYTES = 200 * 1024;
export function validatePhotoDataUrl(value) {
  if (value === null) return { ok: true, photoDataUrl: null };
  if (typeof value !== "string") return { ok: false, error: "Foto inválida." };
  const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) return { ok: false, error: "Use uma imagem JPG, PNG ou WebP." };
  const [, type, base64] = match;
  if (base64.length % 4 !== 0) return { ok: false, error: "Foto inválida." };
  let bytes;
  try { bytes = Buffer.from(base64, "base64"); } catch { return { ok: false, error: "Foto inválida." }; }
  if (!bytes.length) return { ok: false, error: "Foto vazia." };
  if (bytes.length > MAX_PHOTO_BYTES)
    return { ok: false, error: "Foto muito grande. Envie uma imagem menor." };
  const signatureOk =
    (type === "jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (type === "png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) ||
    (type === "webp" && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP");
  if (!signatureOk) return { ok: false, error: "O arquivo não é uma imagem JPG, PNG ou WebP válida." };
  return { ok: true, photoDataUrl: value };
}

export const maskPixKey = (key) => {
  const raw = String(key || "").trim();
  if (raw.includes("@")) { const [a, b] = raw.split("@"); return `${a.slice(0, 2)}***@${b}`; }
  const d = onlyDigits(raw);
  if (d.length >= 8) return `***${d.slice(-4)}`;
  return raw.length > 8 ? `${raw.slice(0, 4)}***${raw.slice(-4)}` : "***";
};
