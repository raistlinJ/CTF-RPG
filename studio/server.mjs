import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { designWithAI, planWithAI, testConnection, listModels, ProviderError } from "./providers.mjs";
import { blenderAction, planModel } from "./blender.mjs";
import { settingsStore } from "./settings.mjs";

const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function createApi(env) {
  const store = settingsStore(env);
  let generating = false;
  return async function api(req, res, next) {
    const send = (status, data) => {
      if (res.destroyed) return;
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(data));
    };
    const match = /^\/api\/studio\/(status|settings|models|test|plan|design|blender|blueprint)$/.exec(
      req.url,
    );
    if (!match) return next();
    const action = match[1];
    const generation = ["plan", "design", "blueprint", "blender"].includes(action);
    if (!localHost.test(req.headers.host || ""))
      return send(403, { error: "Open Studio on localhost." });
    if (req.method === "GET" && action === "status") return send(200, store.status());
    if (req.method === "GET" && action === "settings") return send(200, store.publicSettings());
    if (
      req.method !== "POST" ||
      req.headers["content-type"]?.split(";")[0] !== "application/json" ||
      !["http://" + req.headers.host, "https://" + req.headers.host].includes(req.headers.origin)
    )
      return send(403, { error: "Same-origin JSON requests only." });
    if (action === "status") return send(405, { error: "Use GET for status." });
    if (generation) {
      if (action !== "blender" && !store.status().enabled)
        return send(503, { error: "Choose a model in Model settings first." });
      if (generating) return send(429, { error: "Another scene is being generated." });
      generating = true;
    }
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    try {
      let text = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        text += chunk;
        if (text.length > (action === "plan" ? 512000 : 144000)) return send(413, { error: "Request too large." });
      }
      const data = JSON.parse(text);
      if (action === "blueprint")
        return send(200, { parts: await planModel(data, store.active(), abort.signal) });
      if (action === "blender") {
        const result = await blenderAction(data, env, abort.signal);
        if (!Buffer.isBuffer(result)) return send(200, result);
        if (!res.destroyed) {
          res.writeHead(200, { "content-type": "model/gltf-binary", "cache-control": "no-store" });
          res.end(result);
        }
        return;
      }
      if (action === "plan")
        return send(200, await planWithAI(data, store.active(), undefined, abort.signal));
      if (action === "design") return send(200, await designWithAI(data, store.active(), abort.signal));
      const draft = store.draft(data, action !== "models");
      if (action === "settings") return send(200, store.save(draft));
      const config = store.resolve(draft);
      if (action === "models") return send(200, { models: await listModels(config, abort.signal) });
      await testConnection(config, abort.signal);
      return send(200, { ok: true });
    } catch (e) {
      if (e.name === "ZodError" || e instanceof SyntaxError)
        return send(400, {
          error: generation ? "Invalid design request." : "Check the provider, URL, key and model ID.",
        });
      if (e instanceof ProviderError) return send(400, { error: e.message });
      if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ISSUER/.test(e.code || ""))
        return send(502, {
          error: "SSL certificate validation failed. Check the certificate and hostname.",
        });
      if (e.name === "AbortError") return send(504, { error: "The provider request timed out." });
      if (action === "blender")
        return send(502, { error: "Blender did not produce a readable GLB. Check the exporter." });
      return send(502, {
        error: "Could not reach the model provider. Check the URL and network connection.",
      });
    } finally {
      if (generation) generating = false;
    }
  };
}
export function serve(env = process.env) {
  const api = createApi(env);
  return createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    if (!localHost.test(req.headers.host || "")) {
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
