import {createWorkerSQLiteAdapter} from "./sqlite-worker-adapter.mjs";
import {spoolUpload} from "./native-upload.mjs";
import {stat as fileStat, readFile, writeFile, rename, rm} from "node:fs/promises";
import {assetKeyPattern, assetTypes} from "./packs.mjs";
import {pageRoute} from '../lib/page-routes.mjs';
import {createAuthRateLimiter} from './auth-rate-limit.mjs';
import { THEME_UPLOAD_LIMIT, MAP_UPLOAD_REQUEST_LIMIT, PACK_IMPORT_REQUEST_LIMIT, BACKUP_IMPORT_REQUEST_LIMIT, CTFD_IMPORT_REQUEST_LIMIT, CHALLENGE_FILE_LIMIT, PUBLIC_BACKUP_ASSET_LIMIT } from "../lib/pack-limits.mjs";
// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  existsSync,
  mkdirSync,
  statSync,
  createReadStream,
  realpathSync,
} from "node:fs";
import { resolve, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseChallenges } from "../lib/config-schema.mjs";
import { runtimeConfig } from "../lib/runtime-config.mjs";
import { ensureStartupAdmin } from "./protected-admin.mjs";
import { createSQLiteAdapter, initializeSchema } from "./sqlite.mjs";
import { exportFullBackup } from "./backup.mjs";
import { readdirSync, lstatSync } from "node:fs";
import { createApi } from "./api.mjs";
import { byteRange } from "./byte-range.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The root .env is loaded for native Node; Compose passes the same values as env.
if (existsSync(resolve(root, ".env"))) process.loadEnvFile(resolve(root, ".env"));
const config = runtimeConfig(process.env);
const challenges = parseChallenges(
  existsSync(resolve(process.env.CHALLENGES_CONFIG || resolve(root, "content/challenges.yaml")))
    ? readFileSync(resolve(process.env.CHALLENGES_CONFIG || resolve(root, "content/challenges.yaml")), "utf8")
    : "challenges: []",
  null,
);
const output = resolve(root, "selfhost/dist");
if (!existsSync(resolve(output, "index.html")))
  throw Error("Run npm run build:selfhost first.");
const databasePath = resolve(
  process.env.DATABASE_PATH || resolve(root, "data/quest.sqlite"),
);
mkdirSync(dirname(databasePath), { recursive: true });
const execution=process.env.DATABASE_EXECUTION || 'main';
if(!['main','worker'].includes(execution)) throw Error('DATABASE_EXECUTION must be main or worker.');
let sqlite;
let db;
if(execution==='worker') db=await createWorkerSQLiteAdapter(databasePath);
else {sqlite=new DatabaseSync(databasePath);initializeSchema(sqlite);db=createSQLiteAdapter(sqlite);}
await ensureStartupAdmin(db, config, process.env.ADMIN_PASSWORD);
const secure = process.env.SECURE_COOKIES === "true";
function publicAssets() {
  const files = {};
  const directory = resolve(root, "public");
  let size = 0;
  function walk(path, prefix) {
    for (const name of readdirSync(path)) {
      const full = resolve(path, name),
        info = lstatSync(full);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) walk(full, prefix + name + "/");
      else {
        size += info.size;
        if (size > PUBLIC_BACKUP_ASSET_LIMIT)
          throw Error("Local assets exceed the backup limit.");
        files[prefix + name] = new Uint8Array(readFileSync(full));
      }
    }
  }
  walk(directory, "public/");
  return files;
}
const assetDirectory = resolve(
  process.env.ASSET_PATH || resolve(root, "data/pack-assets"),
);
mkdirSync(assetDirectory, { recursive: true });
const assetStore = {
  async *keys() {
    for (const entry of readdirSync(assetDirectory, { withFileTypes: true }))
      if (entry.isFile() && assetKeyPattern.test(entry.name)) yield entry.name;
  },
  async get(key) {
    const p = resolve(assetDirectory, key);
    try { return new Uint8Array(await readFile(p)); } catch(error) {if(error.code==='ENOENT')return null;throw error;}
  },
  async stat(key) {
    try {return {size:(await fileStat(resolve(assetDirectory,key))).size};} catch(error) {if(error.code==='ENOENT')return null;throw error;}
  },
  async put(key, bytes) {
    const path=resolve(assetDirectory,key), temporary=path+'.'+crypto.randomUUID()+'.tmp';
    try {await writeFile(temporary,bytes,{flag:'wx'});await rename(temporary,path);} finally {await rm(temporary,{force:true});}
  },
};
const readBaseAsset = (path) => {
  const p = resolve(root, "public", "." + path),
    directory = resolve(root, "public");
  if (
    !p.startsWith(directory + sep) ||
    !existsSync(p) ||
    !statSync(p).isFile() ||
    !realpathSync(p).startsWith(realpathSync(directory) + sep)
  )
    return null;
  return new Uint8Array(readFileSync(p));
};
readBaseAsset.stat = async path => {
  const directory=resolve(root,'public'), target=resolve(directory,'.'+path);
  if (!target.startsWith(directory+sep)) return null;
  try {
    if (!realpathSync(target).startsWith(realpathSync(directory)+sep)) return null;
    const info=await fileStat(target);return info.isFile()?{size:info.size}:null;
  } catch(error) {if(error.code==='ENOENT')return null;throw error;}
};
const api = createApi({
  db,
  config,
  challenges,
  secureCookies: secure,
  assetStore,
  readBaseAsset,
  exportBackup: (state) => exportFullBackup(state, publicAssets()),
});
const origin = process.env.PUBLIC_ORIGIN;
if (origin && new URL(origin).origin !== origin)
  throw Error(
    "PUBLIC_ORIGIN must be an origin, for example https://quest.school.org",
  );
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".zip": "application/zip",
  ".mid": "audio/midi",
  ".midi": "audio/midi",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
const authLimits = createAuthRateLimiter();
function rejectSignIn(res) {
  res.writeHead(429, {"Content-Type":"application/json","Retry-After":"60"});
  res.end(JSON.stringify({error:"Too many sign-in attempts. Try again in a minute."}));
}
const server = createServer(async (req, res) => {
  try {
    const requestOrigin = origin || `http://${req.headers.host}`;
    const url = new URL(req.url, requestOrigin);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    if (url.pathname.startsWith('/api/assets/') && req.method==='GET') {
      const key=url.pathname.slice('/api/assets/'.length);
      const info=assetKeyPattern.test(key)?await assetStore.stat(key):null;
      if(!info){res.writeHead(404);return res.end('Not found');}
      const range=/\.(mp4|webm)$/.test(key)?byteRange(req.headers.range,info.size):null;
      res.writeHead(range?.status||200,{...range?.headers,'Content-Type':assetTypes[key.split('.').pop()],
        'Content-Disposition':key.endsWith('.bin')?'attachment':'inline','Cache-Control':'public, max-age=31536000, immutable'});
      if(range?.status===416)return res.end();
      const stream=createReadStream(resolve(assetDirectory,key),range?{start:range.start,end:range.end}:undefined);
      stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);return;
    }
    if (url.pathname.startsWith("/api/")) {
      if (
        url.pathname === "/api/auth" &&
        req.method === "POST" &&
        authLimits.address(req.socket.remoteAddress)
      ) {
        req.resume();
        return rejectSignIn(res);
      }
      const chunks = [];
      let length = 0;
      const bodyLimit =
        url.pathname === "/api/admin/backup" ? BACKUP_IMPORT_REQUEST_LIMIT : url.pathname === "/api/admin/ctfd-import" ? CTFD_IMPORT_REQUEST_LIMIT : url.pathname === "/api/admin/packs" ? PACK_IMPORT_REQUEST_LIMIT : ["/api/admin/theme-audio", "/api/admin/theme-media", "/api/admin/theme-sounds"].includes(url.pathname) ? THEME_UPLOAD_LIMIT : url.pathname === "/api/admin/maps" ? MAP_UPLOAD_REQUEST_LIMIT : url.pathname === "/api/admin/challenge-videos" ? 4 * 1024 * 1024 : url.pathname === "/api/admin/challenge-files" ? CHALLENGE_FILE_LIMIT : 524288;
      const rejectUpload = () => {
        req.resume(); // Drain without retaining the rejected upload or closing before the response flushes.
        res.writeHead(413, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ error: url.pathname === "/api/admin/ctfd-import"
          ? "CTFd request exceeds 65 MB. Use the web importer to prepare exports up to 512 MB before uploading."
          : `Upload exceeds the ${Number((bodyLimit / 1024 / 1024).toFixed(2))} MB request limit.` }));
      };
      if (Number(req.headers["content-length"]) > bodyLimit) { rejectUpload(); return; }
      let spooled;
      const multipart=/^multipart\/form-data\b/i.test(req.headers['content-type']||'');
      if(multipart) {
        try {spooled=await spoolUpload(req,bodyLimit);} catch(error) {if(error.status===413){rejectUpload();return;}throw error;}
      } else for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        length += chunk.length;
        if (length > bodyLimit) { rejectUpload(); return; }
        chunks.push(chunk);
      }
      const body = spooled?.body || Buffer.concat(chunks);
      if (url.pathname === "/api/auth" && req.method === "POST") {
        let username;
        try { username = JSON.parse(body.toString("utf8"))?.username; } catch {}
        if (authLimits.account(req.socket.remoteAddress,username)) return rejectSignIn(res);
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers))
        if (value)
          headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      try {
      const response = await api(
        new Request(url, {
          duplex: "half",
          method: req.method,
          headers,
          body: ["GET", "HEAD"].includes(req.method)
            ? undefined
            : spooled || body.length
              ? body
              : undefined,
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body && response.headers.get("content-type") === "application/zip")
        return await pipeline(Readable.fromWeb(response.body), res);
      return res.end(Buffer.from(await response.arrayBuffer()));
      } finally {await spooled?.cleanup();}
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405);
      return res.end();
    }
    const path = decodeURIComponent(url.pathname);
    // Only expose public assets and built client files. YAML and SQLite are outside both roots.
    let file = null;
    for (const directory of [resolve(root, "public"), output]) {
      const candidate = resolve(directory, "." + path);
      if (
        candidate.startsWith(directory + sep) &&
        existsSync(candidate) &&
        statSync(candidate).isFile()
      ) {
        const real = realpathSync(candidate);
        if (real.startsWith(realpathSync(directory) + sep)) {
          file = candidate;
          break;
        }
      }
    }
    if (!file && pageRoute(path))
      file = resolve(output, "index.html");
    if (!file) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const range = /\.(mp4|webm)$/.test(file) ? byteRange(req.headers.range, statSync(file).size) : null;
    res.writeHead(range?.status || 200, {
      ...range?.headers,
      "Content-Type": types[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    if (req.method === "HEAD" || range?.status === 416) return res.end();
    createReadStream(file, range ? {start:range.start,end:range.end} : undefined).pipe(res);
  } catch {
    if (res.headersSent || res.destroyed) { res.destroy(); return; }
    if (req.url?.startsWith("/api/")) {
      res.writeHead(400, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Invalid API request." }));
    } else { res.writeHead(400); res.end("Invalid request"); }
  }
});
const host = process.env.HOST || "0.0.0.0",
  port = Number(process.env.PORT || 3000);
server.listen(port, host, () =>
  console.log(
    `CTF-RPG listening on http://${host}:${server.address().port}`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      if(sqlite)sqlite.close();else await db.close();
      process.exit(0);
    }),
  );
