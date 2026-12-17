import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readProject, writeProject } from "../src/project.mjs";
import { triangle } from "./triangle.mjs";
import { demo } from "../src/demo.mjs";

test("Walk through a room, preview a model edit, then convert and reopen an adventure", async (t) => {
  const listen = async (server) => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return "http://127.0.0.1:" + server.address().port;
  };
  const calls = [];
  const dir = await mkdtemp(join(tmpdir(), "studio-browser-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const providerUrl = await listen(
    createServer(async (req, res) => {
      if (req.url === "/v1/models") {
        res.end(JSON.stringify({ data: [{ id: "second-model" }, { id: "test-model" }] }));
        return;
      }
      let payload = "";
      for await (const chunk of req) payload += chunk;
      const body = JSON.parse(payload);
      if (body.messages.length === 1) {
        res.end(JSON.stringify({ choices: [{ message: { content: "OK" } }] }));
        return;
      }
      const input = JSON.parse(body.messages[1].content);
      calls.push({ input, authorization: req.headers.authorization });
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(
                  Array.isArray(input.current)
                    ? input.current.map((part, index) => (index ? part : { ...part, color: "#eeaa55" }))
                    : input.items
                      ? { looks: input.items.map((item) => ({ ...item.current, accent: "#fc9374" })) }
                      : { ...input.current, palette: "moss" },
                ),
              },
            },
          ],
        }),
      );
    }),
  );
  const { serve } = await import("../server.mjs");
  const url = await listen(serve({ STUDIO_SETTINGS_PATH: join(dir, "settings.json") }));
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
  await click("Sunset");
  await click("Upload panorama");
  const panorama = page.getByLabel("Panorama image");
  await panorama.setInputFiles({
    name: "invalid.png",
    mimeType: "image/png",
    buffer: Buffer.from("broken"),
  });
  await click("Use panorama");
  await page.getByRole("alert").waitFor();
  await panorama.setInputFiles({
    name: "sky.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await click("Use panorama");
  await button("Remove panorama").waitFor();
  await click("Remove panorama");
  await page.locator("button[title=Undo]").click();
  await button("Remove panorama").waitFor();
  await page.locator("button[title=Redo]").click();
  await button("Upload panorama").waitFor();
  const autoCamera = page.getByRole("switch", { name: "Auto camera" });
  assert.equal(await autoCamera.count(), 0);
  await click("Walk through");
  assert.ok(await autoCamera.isChecked());
  assert.equal(await autoCamera.innerText(), "Auto");
  await autoCamera.click();
  await click("Exit preview");
  await click("Walk through");
  assert.ok(!(await autoCamera.isChecked()));
  assert.equal(await autoCamera.innerText(), "Manual");
  await page.locator(".stage canvas").hover();
  await page.mouse.wheel(0, -100);
  await page.mouse.down();
  await page.mouse.move(795, 408);
  await page.mouse.up();
  await page.getByRole("img", { name: "Forward is East" }).waitFor();
  const angle = () => page.locator(".camera-heading svg").evaluate((el) => el.style.transform);
  const manual = await angle();
  await page.waitForTimeout(850);
  assert.equal(await angle(), manual);
  await autoCamera.click();
  await page.waitForTimeout(300);
  assert.equal(await angle(), manual);
  await page.keyboard.press("w");
  await button("Enter Memory search").waitFor();
  // The interaction can appear before or after the pause on slower GPUs.
  // Check the final heading here. The camera unit tests cover the delay.
  await page.waitForFunction(() => {
    const dial = document.querySelector(".camera-heading svg");
    const matrix = new DOMMatrix(getComputedStyle(dial).transform);
    return Math.abs(matrix.a) < 0.001 && matrix.b < 0;
  });
  await page.keyboard.press("e");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await page.keyboard.press("Enter");
  await page.locator("dialog").getByText("Memory search", { exact: true }).waitFor();
  await click("Continue exploring");
  await click("Exit preview");
  await click("AI designer");
  await click("Model settings");
  const provider = page.getByLabel("Provider", { exact: true });
  await provider.selectOption("claude");
  assert.equal(
    await page.getByLabel("API URL", { exact: true }).inputValue(),
    "https://api.anthropic.com/v1",
  );
  const ssl = page.getByRole("switch", { name: "Validate SSL certificate" });
  assert.ok(await ssl.isChecked());
  await ssl.click();
  await page.getByText(/identity won’t be verified/).waitFor();
  await provider.selectOption("openai");
  assert.ok(await ssl.isChecked());
  await page.getByLabel("API URL", { exact: true }).fill(providerUrl + "/v1");
  await page.getByLabel("API key", { exact: true }).fill("test-key");
  await click("Fetch models");
  await page.getByText(/2 models available/).waitFor();
  const combo = page.getByRole("combobox", { name: "Model", exact: true });
  await combo.click();
  await page.getByRole("option", { name: "test-model" }).click();
  await click("Test connection");
  await page.getByText(/responded successfully/).waitFor();
  await click("Save");
  await page.getByText("Selected model · test-model").waitFor();
  await click("Model settings");
  await combo.waitFor();
  assert.equal(await combo.inputValue(), "test-model");
  assert.equal(await page.getByLabel("API key", { exact: true }).inputValue(), "");
  await combo.fill("second-model");
  await click("Cancel");
  await page.locator("textarea").fill("Add greenery");
  await click("Preview AI changes");
  await click("Generate preview");
  await click("Apply changes");
  assert.equal(await button("Biosphere").getAttribute("aria-pressed"), "true");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].authorization, "Bearer test-key");
  assert.ok(!JSON.stringify(calls[0].input).includes("Memory search"));
  await click("Asset designer");
  await click("Fill 15 missing designs offline");
  await click("Apply changes");
  await page.locator("button[title=Undo]").click();
  await click("Asset designer");
  await click("Design with AI");
  await page.locator(".asset-right select").selectOption("world");
  await page.locator(".asset-right textarea").fill("Add coral highlights");
  await click("Preview 15 designs");
  await page.getByText(/Preview ready/).waitFor();
  await click("Customize");
  const target = page.locator(".asset-left select");
  await target.selectOption("character:guide");
  await click("Analyst");
  await target.selectOption("challenge:station-2");
  await page.getByRole("combobox", { name: "Model", exact: true }).selectOption("workstation");
  await click("Apply changes");
  assert.equal(calls.length, 3);
  assert.ok(!JSON.stringify(calls.slice(1)).includes("Mara"));
  await page.locator("button[title=Undo]").click();
  await page.locator("button[title=Redo]").click();
  await click("Walk through");
  await page.keyboard.press("d");
  await button("Enter Memory search").waitFor();
  await page.keyboard.press("Enter");
  await click("Continue exploring");
  await click("Exit preview");
  const enhanced = await readProject([await readFile(await save())]);
  const designs = enhanced.game.theme.studio.designs;
  assert.equal(Object.keys(designs).length, 15);
  assert.equal(designs["player:web"].accent, "#fc9374");
  assert.equal(designs["character:guide"].equipment, "tablet");
  assert.equal(designs["challenge:station-2"].model, "workstation");
  assert.equal(enhanced.game.theme.studio.scenes[0].palette, "moss");
  assert.equal(enhanced.game.theme.studio.scenes[0].boundary, "sunset");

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
  // Exercise the same route first with a key, then with an incantation.
  const sample = demo();
  const upload = async () =>
    load({
      name: "walkthrough.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(writeProject(sample, sample.game.theme.studio.scenes)),
    });
  async function vault() {
    await upload();
    await page.getByRole("button", { name: /Server Vault floor plan/ }).click();
    await click("Walk through");
    await page.keyboard.press("w");
    await page.keyboard.press("w");
    await button("Enter Access code").waitFor();
  }
  const advance = async () => {
    for (let i = 0; i < 4; i++) await page.keyboard.press("w");
    await page.getByRole("dialog", { name: "Locked route" }).waitFor();
  };
  await vault();
  await advance();
  assert.ok(await button("Use selected key").isDisabled());
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await click("Simulate solve");
  await page.keyboard.press("i");
  await page.getByRole("dialog", { name: "Inventory" }).getByText("blue key").waitFor();
  await page.keyboard.press("i");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.keyboard.press("w");
  await click("blue key");
  await click("Use selected key");
  await page
    .locator(".walk-tools")
    .getByText(/Signal Tower/)
    .waitFor();
  await click("Exit preview");
  const roundTrip = await readProject([await readFile(await save())]);
  assert.deepEqual(roundTrip.game, sample.game);
  await click("Walk through");
  await click("Inventory");
  await page.getByText("1 simulated solve · 1 open route").waitFor();
  await click("Reset preview");
  await click("Reset and restart");
  await page
    .locator(".walk-tools")
    .getByText(/Reactor Hall/)
    .waitFor();
  await click("Inventory");
  await page.getByText("0 simulated solves · 0 open routes").waitFor();
  await click("Continue exploring");
  await click("Exit preview");

  sample.game.challenges[3].rewards = { keys: [], incantations: ["Northern lights"] };
  sample.game.theme.world.transports[3].lock = { type: "incantation", phrase: "northern LIGHTS" };
  await vault();
  await click("Inventory");
  await page.getByLabel("Test with all rewards").check();
  await click("Continue exploring");
  await advance();
  await page.getByLabel("Incantation", { exact: true }).fill("wrong");
  await click("Submit incantation");
  await page.getByRole("alert").waitFor();
  await page.getByLabel("Incantation", { exact: true }).fill("northern");
  await click("Northern lights");
  await click("Submit incantation");
  await page
    .locator(".walk-tools")
    .getByText(/Signal Tower/)
    .waitFor();
  await click("Exit preview");
  await click("Asset library");
  const modelUpload = page.getByLabel("Import GLB", { exact: true });
  for (const texture of [false, true]) {
    await modelUpload.setInputFiles({
      name: texture ? "Textured.glb" : "Plain.glb",
      mimeType: "model/gltf-binary",
      buffer: triangle(undefined, texture),
    });
    await page
      .locator(".lib-view strong")
      .getByText(texture ? "Textured" : "Plain")
      .waitFor();
    await page.locator(".lib-view canvas").waitFor();
    assert.equal(await page.getByText(/WebGL 2 is needed|Unable to preview/).count(), 0);
  }
  await page.getByLabel("Assign to", { exact: true }).selectOption("prop:console");
  await page.getByLabel("Animation", { exact: true }).selectOption("-1");
  await click("Assign model");
  await click("Save library");
  const modelZip = await save();
  const { library } = (await readProject([await readFile(modelZip)])).game.theme.studio;
  assert.equal(library.items.length, 2);
  assert.equal(library.bindings["prop:console"].clip, -1);
  assert.equal(library.bindings["prop:console"].src, library.items[1].src);
  await load([modelZip]);
  await click("Asset library");
  await page.getByLabel("Assign to", { exact: true }).selectOption("prop:console");
  assert.equal(await page.getByLabel("Animation", { exact: true }).inputValue(), "-1");
  await click("Unlink");
  await click("Remove");
  await click("Save library");
  const updated = await readProject([await readFile(await save())]);
  assert.equal(updated.game.theme.studio.library.items.length, 1);
  assert.equal(updated.media[library.items[1].src], undefined);
  if (process.env.STUDIO_TEST_BLENDER) {
    await click("Asset library");
    await click("Blender");
    await page.getByLabel("AI model instructions").fill("Use an amber base");
    await click("Generate with AI");
    await page.locator(".lib-view strong").getByText("Custom Field terminal").waitFor();
    await click("Blender");
    assert.ok(await page.getByLabel("Refine last build").isChecked());
    await click("Cancel");
  }
  assert.deepEqual(errors, []);
});
