import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, isAbsolute, join, normalize, relative, resolve } from "node:path";

const parsedPort = Number.parseInt(process.env.PORT || "4173", 10);
const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65_535 ? parsedPort : 4173;
const host = process.env.HOST || "127.0.0.1";
const root = resolve(process.cwd(), "public");

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const securityHeaders = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
};
if (process.env.DIN_BRIEF_TEST_CLOUD === '1') {
  securityHeaders['Content-Security-Policy'] = securityHeaders['Content-Security-Policy'].replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:9098 http://127.0.0.1:8088 http://127.0.0.1:9198");
}

const server = createServer((request, response) => {
  if (!["GET", "HEAD"].includes(request.method || "")) {
    respond(response, 405, "Method not allowed", { Allow: "GET, HEAD" }, request.method === "HEAD");
    return;
  }

  let requestedPath;
  try {
    requestedPath = decodeURIComponent(new URL(request.url || "/", "http://127.0.0.1").pathname);
  } catch {
    respond(response, 400, "Bad request", {}, request.method === "HEAD");
    return;
  }

  if (requestedPath.includes("\0")) {
    respond(response, 400, "Bad request", {}, request.method === "HEAD");
    return;
  }

  const filePath = normalize(join(root, requestedPath === "/" ? "index.html" : requestedPath));
  const pathFromRoot = relative(root, filePath);
  if (pathFromRoot.startsWith("..") || isAbsolute(pathFromRoot)) {
    respond(response, 404, "Not found", {}, request.method === "HEAD");
    return;
  }

  let fileStat;
  try {
    fileStat = statSync(filePath);
  } catch {
    respond(response, 404, "Not found", {}, request.method === "HEAD");
    return;
  }

  if (!fileStat.isFile()) {
    respond(response, 404, "Not found", {}, request.method === "HEAD");
    return;
  }

  response.writeHead(200, {
    ...securityHeaders,
    "Cache-Control": "no-cache, max-age=0",
    "Content-Length": fileStat.size,
    "Content-Type": types[extname(filePath)] || "application/octet-stream",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }

  const stream = createReadStream(filePath);
  stream.on("error", () => {
    if (!response.headersSent) response.writeHead(500, securityHeaders);
    response.end("Internal server error");
  });
  stream.pipe(response);
});

server.listen(port, host, () => {
  console.log(`DIN-Brief Studio laeuft auf http://${host}:${port}`);
});

function respond(response, status, message, extraHeaders = {}, headOnly = false) {
  const body = Buffer.from(message, "utf8");
  response.writeHead(status, {
    ...securityHeaders,
    ...extraHeaders,
    "Content-Length": body.byteLength,
    "Content-Type": "text/plain; charset=utf-8",
  });
  response.end(headOnly ? undefined : body);
}
