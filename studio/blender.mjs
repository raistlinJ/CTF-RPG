import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { GLB_FILE_LIMIT } from "../lib/pack-limits.mjs";
import { inspectGLB } from "../lib/glb.mjs";
import { complete, ProviderError } from "./providers.mjs";

const vector = (min, max) => z.array(z.number().min(min).max(max)).length(3);
export const partsSchema = z
  .array(
    z
      .object({
        shape: z.enum(["box", "cylinder", "sphere", "cone"]),
        at: vector(-10, 10),
        size: vector(0.001, 10),
        rotate: vector(-360, 360).default([0, 0, 0]),
        bevel: z.number().min(0).max(0.3).default(0.025),
        color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
        finish: z.enum(["matte", "metal", "light"]).default("matte"),
      })
      .strict(),
  )
  .min(1)
  .max(80);

export async function planModel(input, config, signal, send) {
  const request = z
    .object({ instruction: z.string().trim().min(1).max(1200), current: partsSchema.optional() })
    .strict()
    .parse(input);
  if (!config.url || !config.model) throw new ProviderError("Choose a model in Model settings first.");
  const messages = [
    {
      role: "system",
      content: `Design one original low-poly game model in Blender. Return only a JSON array of 8–36 parts. Example part: {"shape":"box","at":[0,0,0.3],"size":[1,0.6,0.6],"rotate":[0,0,0],"color":"#337788","finish":"metal","bevel":0.02}. Shape is box, cylinder, sphere or truncated cone (use "cone"). XYZ centers, Z up, front faces -Y. Ground z=0. Full positive dimensions from .001 to 10. Optional rotation XYZ degrees, optional bevel 0 to .3. Finish matte, light or metal. Use clear silhouettes, cohesive colors and small details. Preserve unaffected parts when refining. No scripts, prose or URLs.`,
    },
    { role: "user", content: JSON.stringify(request) },
  ];
  const answer = await complete(config, messages, { maxTokens: 6200, timeout: 90000, signal, send });
  try {
    return partsSchema.parse(JSON.parse(answer));
  } catch {
    throw new ProviderError("The provider returned an invalid model. Try a simpler description.");
  }
}

// Connect to the loopback endpoint of Blender Lab's MCP add-on. Only two
// fixed operations are supported. No user or provider code is forwarded.
function addon(port, output, signal) {
  const code = output
    ? `import bpy
if not any(obj.type in {"MESH","CURVE","FONT","SURFACE"} for obj in bpy.context.selected_objects):
    result = {"empty": True}
else:
    bpy.ops.export_scene.gltf(filepath=${JSON.stringify(output)}, export_format="GLB", use_selection=True, export_cameras=False, export_lights=False, export_extras=False, export_draco_mesh_compression_enable=False, will_save_settings=False)
    result = {"exported": True}`
    : 'import bpy; result = {"version": bpy.app.version_string, "selected":len(bpy.context.selected_objects)}';
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port, signal });
    const fail = () => {
      socket.destroy();
      reject(new ProviderError("Check that the Blender Lab MCP add-on is running on this port."));
    };
    const timer = setTimeout(fail, 45000);
    let value = "";
    socket.on("close", () => clearTimeout(timer));
    socket.on("error", fail);
    socket.on("connect", () =>
      socket.write(JSON.stringify({ type: "execute", strict_json: true, code }) + "\0"),
    );
    socket.setEncoding("utf8");
    socket.on("end", fail);
    socket.on("data", (chunk) => {
      value += chunk;
      if (value.length > 1024 * 1024) return fail();
      if (!value.includes("\0")) return;
      socket.destroy();
      try {
        const response = JSON.parse(value.split("\0")[0]);
        if (response.result?.empty) return reject(new ProviderError("Select a mesh in Blender first."));
        if (response.status !== "ok" || !(output ? response.result?.exported : response.result?.version))
          return reject(
            new ProviderError(
              "Blender could not export the selection. Check Object Mode and the glTF exporter.",
            ),
          );
        resolve(response.result);
      } catch {
        fail();
      }
    });
  });
}

export async function blenderAction(data, env, signal) {
  const { action, port, parts } = z
    .object({
      action: z.enum(["check", "build", "connect", "selection"]),
      port: z.number().int().min(1024).max(65535).default(9876),
      parts: partsSchema.optional(),
    })
    .strict()
    .parse(data);
  if (action === "connect") return addon(port, null, signal);
  const binary =
    env.STUDIO_BLENDER_PATH ||
    (process.platform === "darwin" ? "/Applications/Blender.app/Contents/MacOS/Blender" : "blender");
  const run = async (args) => {
    try {
      return await promisify(execFile)(binary, args, {
        timeout: 60000,
        signal,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      });
    } catch (error) {
      throw new ProviderError(
        error.code === "ENOENT"
          ? "Blender not found. Start Studio locally with STUDIO_BLENDER_PATH set to the Blender executable."
          : "Blender could not finish. Check the Blender installation and try again.",
      );
    }
  };
  if (action === "check") return { version: (await run(["--version"])).stdout.split("\n")[0] };
  if (action === "build" && !parts) throw new ProviderError("Choose a blueprint first.");
  const dir = await mkdtemp(join(tmpdir(), "studio-model-"));
  try {
    const output = join(dir, "asset.glb");
    if (action === "selection") await addon(port, output, signal);
    else {
      const source = join(dir, "parts.json");
      await writeFile(source, JSON.stringify(parts));
      await run([
        "--background",
        "--factory-startup",
        "--disable-autoexec",
        "--python-exit-code",
        "1",
        "--python",
        fileURLToPath(new URL("./build-model.py", import.meta.url)),
        "--",
        source,
        output,
      ]);
    }
    if ((await stat(output)).size > GLB_FILE_LIMIT)
      throw new ProviderError("Export exceeds 16 MB. Reduce texture resolution or simplify the mesh.");
    const bytes = await readFile(output);
    try {
      inspectGLB(bytes);
    } catch (error) {
      throw new ProviderError(error.message);
    }
    return bytes;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
