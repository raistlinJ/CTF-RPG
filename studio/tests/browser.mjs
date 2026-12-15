import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readProject } from "../src/project.mjs";

test("Walk through a room, preview a model edit, then convert and reopen an adventure", async (t) => {
  const listen = async (server) => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return "http://127.0.0.1:" + server.address().port;
  };
  const calls = [];
  process.env.STUDIO_AI_URL = await listen(
    createServer(async (req, res) => {
      let payload = "";
      for await (const chunk of req) payload += chunk;
      const input = JSON.parse(JSON.parse(payload).messages[1].content);
      calls.push({ input, authorization: req.headers.authorization });
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ ...input.current, palette: "moss" }) } }],
        }),
      );
    }),
  );
  process.env.STUDIO_AI_MODEL = "test-model";
  process.env.STUDIO_AI_KEY = "test-key";
  const { serve } = await import("../server.mjs");
  const url = await listen(serve());
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1360, height: 816 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const load = async (files) => {
    await click("Import");
    await page.locator("input[type=file]").setInputFiles(files);
    await click("Import and convert to 3D");
    await page.locator("dialog").waitFor({ state: "hidden" });
  };
  const save = async () => {
    await click("Export");
    const [download] = await Promise.all([page.waitForEvent("download"), click("Download 3D game ZIP")]);
    return download.path();
  };
  await page.goto(url);
  await click("Walk through");
  await page.keyboard.press("d");
  await button("Enter Memory search").waitFor();
  await page.keyboard.press("e");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await page.keyboard.press("Enter");
  await page.locator("dialog").getByText("Memory search", { exact: true }).waitFor();
  await click("Continue exploring");
  await click("Exit preview");
  await click("AI designer");
  await page.locator("textarea").fill("Add greenery");
  await click("Preview AI changes");
  await click("Generate preview");
  await click("Apply changes");
  assert.equal(await button("Biosphere").getAttribute("aria-pressed"), "true");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].authorization, "Bearer test-key");
  assert.ok(!JSON.stringify(calls[0].input).includes("Memory search"));
  const enhanced = await readProject([await readFile(await save())]);
  assert.equal(enhanced.game.theme.studio.scenes[0].palette, "moss");

  const pair = ["theme", "content"].map((k) =>
    fileURLToPath(new URL("../../theme-packs/student-branches-" + k + ".zip", import.meta.url)),
  );
  await load(pair);
  const count = await page.locator(".maprow").count();
  assert.ok(count > 1);
  await click("Blueprint");
  await click("Generate");
  await page.locator("dialog select").first().selectOption("ember");
  await page.locator("dialog select").last().selectOption("all");
  await click("Generate preview");
  await page.locator(".maprow").nth(1).click();
  await click("Apply changes");
  await page.locator("button[title=Undo]").click();
  await page.locator("button[title=Redo]").click();
  await click("3D view");
  await load([await save()]);
  assert.equal(await page.locator(".maprow").count(), count);
  assert.equal(await button("Foundry").getAttribute("aria-pressed"), "true");
  assert.deepEqual(errors, []);
});
