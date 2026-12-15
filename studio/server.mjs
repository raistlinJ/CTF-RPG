import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { planWithAI } from "./src/ai.mjs";

export const config = {
  url: process.env.STUDIO_AI_URL,
  model: process.env.STUDIO_AI_MODEL,
  token: process.env.STUDIO_AI_KEY,
};
const enabled = !!(config.url && config.model);
let generating = false;
export async function api(req, res, next) {
  const send = (status, data) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(data));
  };
  if (req.url === "/api/studio/status" && req.method === "GET")
    return send(200, { enabled, model: enabled ? config.model : null });
  if (req.url !== "/api/studio/plan") return next();
  if (
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json" ||
    !["http://" + req.headers.host, "https://" + req.headers.host].includes(req.headers.origin)
  )
    return send(403, { error: "Same-origin JSON requests only." });
  if (!enabled) return send(503, { error: "Configure STUDIO_AI_URL and STUDIO_AI_MODEL first." });
  if (generating) return send(429, { error: "Another scene is being generated." });
  generating = true;
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    let text = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 144000) return send(413, { error: "Scene brief too large." });
    }
    const result = await planWithAI(JSON.parse(text), config, fetch, abort.signal);
    send(200, result);
  } catch (e) {
    if (e.name === "ZodError" || e instanceof SyntaxError)
      return send(400, { error: "Invalid scene or response format." });
    send(502, {
      error: /^(The model returned|Model endpoint returned)/.test(e.message)
        ? e.message
        : "Could not reach the model. Check the endpoint and timeout.",
    });
  } finally {
    generating = false;
  }
}
export function serve() {
  return createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || "")) {
      res.writeHead(403);
      res.end("Open Studio on localhost.");
      return;
    }
    api(req, res, async () => {
      const path = req.url.split("?")[0];
      if (!/^\/(?:index\.html|assets\/[\w.-]+)?$/.test(path) || !["HEAD", "GET"].includes(req.method)) {
        res.writeHead(404);
        res.end();
        return;
      }
      try {
        const file = path === "/" ? "index.html" : path.slice(1);
        const body = await readFile(new URL("./dist/" + file, import.meta.url));
        res.writeHead(200, {
          "Content-Type":
            { css: "text/css", js: "text/javascript", html: "text/html", woff2: "font/woff2" }[
              file.split(".").pop()
            ] || "application/octet-stream",
        });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end("Build Studio before starting.");
      }
    });
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.STUDIO_PORT || 4176);
  serve().listen(port, process.env.STUDIO_HOST || "127.0.0.1", () =>
    console.log("CTF-RPG Studio · http://localhost:" + port),
  );
}
