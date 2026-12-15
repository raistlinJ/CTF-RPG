import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { connectionSchema, endpoints, ProviderError } from "./providers.mjs";

const savedSchema = connectionSchema.extend({ useEnvKey: z.boolean() });
const draftSchema = connectionSchema.extend({ keepKey: z.boolean().default(false) });

function status(config) {
  const enabled = !!(config.url && config.model);
  return { enabled, model: enabled ? config.model : null };
}

export function settingsStore(env = process.env) {
  const filename = env.STUDIO_SETTINGS_PATH || join(homedir(), ".ctf-rpg-studio", "model-settings.json");
  const defaults = {
    provider: env.STUDIO_AI_PROVIDER || "openai",
    url: env.STUDIO_AI_URL || "",
    model: env.STUDIO_AI_MODEL || "",
    verifySSL: true,
    useEnvKey: !!(env.STUDIO_AI_KEY && env.STUDIO_AI_URL),
  };
  // Refuse credential-bearing URLs before exposing environment defaults to the editor.
  if (defaults.url) {
    try {
      endpoints(defaults);
    } catch {
      defaults.url = "";
      defaults.useEnvKey = false;
    }
  }
  let current = defaults;
  try {
    const saved = savedSchema.parse(JSON.parse(readFileSync(filename, "utf8")));
    endpoints(saved);
    current = saved;
  } catch (e) {
    if (e.code !== "ENOENT")
      console.warn("Could not read Studio model settings. Using environment defaults.");
  }

  function resolve(config) {
    const { useEnvKey, ...connection } = config;
    // An environment key may rotate, but must never follow a changed destination.
    if (useEnvKey && config.url === defaults.url && config.provider === defaults.provider)
      connection.token = env.STUDIO_AI_KEY;
    return connection;
  }

  return {
    active: () => resolve(current),
    status: () => status(current),
    publicSettings() {
      const { token, ...settings } = resolve(current);
      return { ...settings, hasKey: !!token };
    },
    draft(input, needsModel) {
      const { keepKey, ...draft } = draftSchema.parse(input);
      endpoints(draft);
      if (needsModel && !draft.model) throw new ProviderError("Select or type a model ID.");
      if (keepKey) {
        if (draft.token || draft.provider !== current.provider || draft.url !== current.url)
          throw new ProviderError("Enter a new API key for this endpoint.");
        return { ...draft, token: current.token, useEnvKey: current.useEnvKey };
      }
      return { ...draft, useEnvKey: false };
    },
    resolve,
    save(draft) {
      const temp = filename + "." + randomUUID();
      try {
        mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
        writeFileSync(temp, JSON.stringify(draft), { flag: "wx", mode: 0o600 });
        renameSync(temp, filename);
      } catch {
        try {
          rmSync(temp, { force: true });
        } catch {}
        throw new ProviderError(
          "Could not save settings. Check the Studio settings folder permissions.",
        );
      }
      current = draft;
      return status(current);
    },
  };
}
