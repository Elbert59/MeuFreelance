// Servidor estático mínimo para desenvolvimento (frontend separado da API).
// Só serve arquivos públicos da pasta frontend/ (allowlist de extensões),
// com contenção de caminho (sem path traversal) e headers de segurança.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};
const port = Number(process.env.FRONTEND_PORT || 5173);

const server = http.createServer(async (req, res) => {
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' http://localhost:3333 http://127.0.0.1:3333; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=()",
    "Cache-Control": "no-store",
  };
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405, headers);
    return res.end("Método não permitido");
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400, headers);
    return res.end("Endereço inválido");
  }
  const name = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = resolve(join(root, name));
  // Contenção: o caminho resolvido precisa ficar dentro de frontend/, sem
  // dotfiles e só com extensão pública (server.mjs nunca é servido).
  if (!file.startsWith(root + sep) || name.split("/").some((part) => part.startsWith("."))
      || !types[extname(file)]) {
    res.writeHead(404, headers);
    return res.end("Não encontrado");
  }
  try {
    const content = await readFile(file);
    res.writeHead(200, { ...headers, "Content-Type": types[extname(file)] });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch {
    res.writeHead(404, headers);
    res.end("Não encontrado");
  }
});
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;
server.listen(port, () => console.log(`Frontend em http://localhost:${port}`));
