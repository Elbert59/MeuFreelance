import crypto from "node:crypto";

// Segredo de assinatura dos tokens.
// - Produção: APP_SECRET é OBRIGATÓRIO, longo (>= 32 caracteres) e nunca pode
//   ser o placeholder do .env.example nem o antigo default de desenvolvimento.
//   Sem isso o servidor NÃO sobe (falha fechada, nunca aberta).
// - Desenvolvimento/teste sem APP_SECRET: gera um segredo aleatório efêmero
//   por processo. Tokens morrem ao reiniciar (o estado também é em memória),
//   mas ninguém consegue forjar token com um segredo conhecido do código-fonte.
const KNOWN_WEAK_SECRETS = new Set([
  "dev-only-secret-troque-em-producao",
  "troque-por-um-segredo-longo-e-aleatorio",
]);
const envSecret = process.env.APP_SECRET || "";
if (process.env.NODE_ENV === "production") {
  if (!envSecret || envSecret.length < 32 || KNOWN_WEAK_SECRETS.has(envSecret)) {
    throw new Error("APP_SECRET forte (>= 32 caracteres aleatórios) é obrigatório em produção.");
  }
} else if (!envSecret) {
  console.warn("[segurança] APP_SECRET não definido: usando segredo efêmero deste processo (só desenvolvimento).");
}
const SECRET = envSecret || crypto.randomBytes(32).toString("hex");

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const sign = (data) => crypto.createHmac("sha256", SECRET).update(data).digest("base64url");

/** Token assinado (formato header.payload.assinatura), com expiração. */
export function issueToken(payload, ttlSeconds = 2 * 60 * 60) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  return `${header}.${body}.${sign(`${header}.${body}`)}`;
}

export function verifyToken(token) {
  if (typeof token !== "string" || token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) return null;
  const expected = sign(`${parts[0]}.${parts[1]}`);
  const a = Buffer.from(expected), b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (header.alg !== "HS256" || header.typ !== "JWT") return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(payload.exp) || payload.exp < now) return null;
    if (Number.isFinite(payload.iat) && payload.iat > now + 60) return null;
    return payload;
  } catch { return null; }
}

// scrypt com parâmetros explícitos (N=16384, r=8, p=1 ≈ 16 MiB por hash).
// Síncrono neste protótipo: bloqueia o event loop por dezenas de ms, por isso
// login/cadastro têm rate-limit e a senha tem tamanho máximo. Produção: fila
// ou worker dedicado + limite por conta/IP no Redis/WAF.
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt" || !parts[1] || !parts[2]) return false;
  const expected = Buffer.from(parts[2], "hex");
  if (expected.length !== 64) return false;
  const candidate = crypto.scryptSync(String(password || ""), parts[1], 64, SCRYPT);
  return crypto.timingSafeEqual(candidate, expected);
}

// Hash descartável para igualar o tempo de resposta do login quando o e-mail
// não existe (sem isso, responder rápido demais revela que a conta não existe
// — enumeração de usuários por timing). Gerado uma vez por processo.
let dummyHash = null;
export function verifyPasswordDummy(password) {
  if (!dummyHash) dummyHash = hashPassword(crypto.randomBytes(24).toString("hex"));
  return verifyPassword(String(password || "").slice(0, 128), dummyHash);
}

export const newId = (prefix) => `${prefix}_${crypto.randomUUID()}`;
export const newNonce = () => crypto.randomBytes(24).toString("base64url");
