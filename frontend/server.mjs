// Servidor estático mínimo para desenvolvimento (frontend separado da API).
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png" };
const port = Number(process.env.FRONTEND_PORT || 5173);
http.createServer(async (req, res) => {
  const name = req.url === "/" ? "index.html" : req.url.slice(1).split("?")[0];
  if (name.includes("..")) { res.writeHead(400); return res.end(); }
  try {
    const file = await readFile(join(root, name));
    res.writeHead(200, { "Content-Type": types[extname(name)] || "application/octet-stream", "X-Content-Type-Options": "nosniff" });
    res.end(file);
  } catch { res.writeHead(404); res.end("Não encontrado"); }
}).listen(port, () => console.log(`Frontend em http://localhost:${port}`));
