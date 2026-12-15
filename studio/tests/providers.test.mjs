import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "../server.mjs";
import { endpoints } from "../providers.mjs";
import { demo } from "../src/demo.mjs";
import { compile } from "../src/project.mjs";
import { brief } from "../src/ai.mjs";

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), "studio-provider-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function listen(t, server, protocol = "http") {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return protocol + "://127.0.0.1:" + server.address().port;
}
async function api(t, env) {
  const url = await listen(t, serve(env));
  return async (action, data, expected = 200) => {
    const res = await fetch(
      url + "/api/studio/" + action,
      data
        ? {
            method: "POST",
            headers: { Origin: url, "Content-Type": "application/json" },
            body: JSON.stringify(data),
          }
        : {},
    );
    const result = await res.json();
    assert.equal(res.status, expected, result.error);
    return result;
  };
}

test("Base URLs and full endpoint URLs keep compatible provider prefixes", () => {
  assert.deepEqual(endpoints({ url: "https://example.test", provider: "openai" }), {
    models: "https://example.test/v1/models",
    chat: "https://example.test/v1/chat/completions",
  });
  assert.deepEqual(endpoints({ url: "https://example.test/proxy/v1/messages/", provider: "claude" }), {
    models: "https://example.test/proxy/v1/models",
    chat: "https://example.test/proxy/v1/messages",
  });
  assert.throws(() => endpoints({ url: "file:///tmp/test" }));
  assert.throws(() => endpoints({ url: "https://example.test/v1?token=abc" }));
});

test("Claude model pages, test and generation share settings, without leaking credentials", async (t) => {
  const dir = await directory(t);
  const env = { STUDIO_SETTINGS_PATH: join(dir, "config.json") };
  const received = [];
  const provider = await listen(
    t,
    createServer(async (req, res) => {
      let data = "";
      for await (const chunk of req) data += chunk;
      const body = data ? JSON.parse(data) : null;
      received.push({ path: req.url, headers: req.headers, body });
      if (req.url === "/v1/models")
        res.end(JSON.stringify({ data: [{ id: "model-b" }], has_more: true, last_id: "model-b" }));
      else if (req.url === "/v1/models?after_id=model-b")
        res.end(JSON.stringify({ data: [{ id: "model-a" }], has_more: false }));
      else
        res.end(
          JSON.stringify({
            content: [
              {
                type: "text",
                text: body.system
                  ? JSON.stringify({ palette: "dusk", brightness: 80, props: [] })
                  : "OK",
              },
            ],
          }),
        );
    }),
  );
  const draft = {
    provider: "claude",
    url: provider + "/v1",
    model: "model-b",
    verifySSL: true,
    token: "private-key",
  };
  const request = await api(t, env);
  assert.deepEqual(await request("models", { ...draft, model: "" }), { models: ["model-a", "model-b"] });
  assert.deepEqual(await request("test", draft), { ok: true });
  assert.equal((await request("status")).enabled, false);
  assert.deepEqual(await request("settings", draft), { enabled: true, model: "model-b" });
  assert.equal((await stat(env.STUDIO_SETTINGS_PATH)).mode & 0o777, 0o600);
  const reopened = await api(t, env);
  const settings = await reopened("settings");
  assert.equal(settings.hasKey, true);
  assert.ok(!JSON.stringify(settings).includes("private-key"));
  const room = compile(demo().game).maps[0];
  const plan = await reopened("plan", brief(room, room.scene, "Dim the lights"));
  assert.equal(plan.palette, "dusk");
  assert.equal(received.length, 4);
  for (const r of received) {
    assert.equal(r.headers["x-api-key"], draft.token);
    assert.ok(r.headers["anthropic-version"]);
    assert.equal(r.headers.authorization, undefined);
  }
  assert.equal(received[2].path, "/v1/messages");
  assert.equal(received[2].body.messages.length, 1);
  assert.equal(received[3].body.messages[0].role, "user");
  assert.match(received[3].body.system, /Edit scenery/);
  assert.equal(received[3].body.model, draft.model);
  const reuse = { ...draft, token: "", keepKey: true };
  await reopened("test", { ...reuse, url: provider + "/other" }, 400);
  await reopened("models", { ...reuse, provider: "openai" }, 400);
  assert.equal(received.length, 4);
  await reopened("settings", { ...reuse, keepKey: false });
  assert.equal((await reopened("settings")).hasKey, false);
});

test("SSL exceptions are per connection, for discovery, tests and saved generation", async (t) => {
  const dir = await directory(t);
  const key = join(dir, "key.pem"),
    cert = join(dir, "cert.pem");
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-new",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-x509",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
  } catch (error) {
    if (error.code === "ENOENT") return t.skip("openssl unavailable");
    throw error;
  }
  const provider = await listen(
    t,
    httpsServer({ key: await readFile(key), cert: await readFile(cert) }, async (req, res) => {
      let payload = "";
      for await (const chunk of req) payload += chunk;
      if (!payload) return res.end(JSON.stringify({ data: [{ id: "local" }] }));
      const content =
        JSON.parse(payload).messages.length === 1
          ? "OK"
          : JSON.stringify({ palette: "ember", brightness: 90, props: [] });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    }),
    "https",
  );
  const env = {
    STUDIO_SETTINGS_PATH: join(dir, "model.json"),
    STUDIO_AI_URL: provider + "/v1/chat/completions",
    STUDIO_AI_KEY: "environment-secret",
  };
  const request = await api(t, env);
  const config = {
    provider: "openai",
    url: env.STUDIO_AI_URL,
    model: "local",
    verifySSL: true,
    keepKey: true,
  };
  assert.match((await request("models", config, 502)).error, /SSL/);
  const exception = { ...config, verifySSL: false };
  assert.deepEqual(await request("models", exception), { models: ["local"] });
  await request("test", exception);
  await request("settings", exception);
  assert.ok(!(await readFile(env.STUDIO_SETTINGS_PATH, "utf8")).includes("environment-secret"));
  const room = compile(demo().game).maps[0];
  const next = await api(t, env);
  assert.equal((await next("plan", brief(room, room.scene, "Warm lighting"))).palette, "ember");
  await next("test", config, 502);
  await next("settings", config);
  await next("plan", brief(room, room.scene, "Warm lighting"), 502);
});

test("An authentication failure returns a useful error without echoing provider details", async (t) => {
  const dir = await directory(t);
  const provider = await listen(
    t,
    createServer((req, res) => {
      res.writeHead(401);
      res.end(req.headers.authorization);
    }),
  );
  const request = await api(t, { STUDIO_SETTINGS_PATH: join(dir, "settings.json") });
  const answer = await request(
    "test",
    { provider: "openai", url: provider, model: "g", verifySSL: true, token: "never-echo" },
    400,
  );
  assert.match(answer.error, /401/);
  assert.doesNotMatch(answer.error, /never-echo/);
});
