import { designBrief, validateLooks } from "./src/designs.mjs";
import { characterFields, objectFields } from "../lib/asset-design.mjs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { z } from "zod";
import { parseBrief, validPlan } from "./src/ai.mjs";
import { assets, boundaries, palettes } from "../lib/studio-scene.mjs";

export class ProviderError extends Error {}

export const connectionSchema = z
  .object({
    provider: z.enum(["openai", "claude"]),
    url: z.string().trim().min(1).max(2048),
    model: z
      .string()
      .trim()
      .max(256)
      .regex(/^[^\x00-\x1f]*$/),
    verifySSL: z.boolean(),
    token: z
      .string()
      .trim()
      .max(4096)
      .regex(/^[\x21-\x7e]*$/)
      .optional(),
  })
  .strict();

export function endpoints(config) {
  let url;
  try {
    url = new URL(config.url);
  } catch {
    throw new ProviderError("Enter a valid HTTP or HTTPS API URL.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ProviderError(
      "Use an HTTP or HTTPS URL without credentials, query parameters or fragments.",
    );
  }
  const claude = config.provider === "claude";
  const path = url.pathname.replace(/\/+$/, "");
  const suffix = claude ? "/messages" : "/chat/completions";
  if (path.endsWith(claude ? "/chat/completions" : "/messages"))
    throw new ProviderError(
      "The URL is for the other provider. Check the provider or use its base URL.",
    );
  const base =
    url.origin + (path ? path.replace(/\/(?:chat\/completions|messages|models)$/, "") : "/v1");
  return { chat: base + suffix, models: base + "/models" };
}

function authHeaders(config) {
  if (config.provider === "claude")
    return {
      "anthropic-version": "2023-06-01",
      ...(config.token ? { "x-api-key": config.token } : {}),
    };
  return config.token ? { Authorization: "Bearer " + config.token } : {};
}

// Use a fresh connection per call. A certificate exception cannot affect another
// provider or any of Studio's other requests. Never follow redirects with credentials.
export function sendRequest(url, { headers, body, signal, verifySSL = true }) {
  const https = url.startsWith("https:");
  return new Promise((resolve, reject) => {
    const req = (https ? httpsRequest : httpRequest)(
      url,
      {
        headers,
        method: body ? "POST" : "GET",
        signal,
        agent: false,
        ...(https ? { rejectUnauthorized: verifySSL } : {}),
      },
      (res) => {
        const chunks = [];
        let length = 0;
        res.on("error", reject);
        res.on("data", (chunk) => {
          length += chunk.length;
          if (length > 4 * 1024 * 1024)
            res.destroy(new ProviderError("The provider response exceeded 4 MB."));
          else chunks.push(chunk);
        });
        res.on("end", () => {
          const status = res.statusCode;
          if (status < 200 || status >= 300) {
            const reason =
              {
                401: "Check the API key.",
                403: "Check model permissions and the API key.",
                404: "Check the API URL and model ID.",
                429: "Check the provider quota or try again later.",
              }[status] || "Check the provider, URL and model.";
            reject(new ProviderError("Provider returned HTTP " + status + ". " + reason));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch {
            reject(new ProviderError("Expected JSON from the provider. Check the API URL."));
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

function options(config, signal, timeout) {
  return {
    verifySSL: config.verifySSL,
    headers: { ...authHeaders(config), Accept: "application/json" },
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout),
  };
}

export async function listModels(config, signal) {
  const { models } = endpoints(config);
  const ids = new Set();
  const request = options(config, signal, 15000);
  const url = new URL(models);
  for (let page = 0; page < 20; page++) {
    const data = await sendRequest(url.href, request);
    if (!Array.isArray(data?.data))
      throw new ProviderError("No model list returned. Check the URL or type a model ID.");
    for (const item of data.data) {
      if (typeof item?.id === "string" && item.id.trim() && item.id.length <= 256) ids.add(item.id);
    }
    if (config.provider !== "claude" || !data.has_more) break;
    if (!data.last_id || data.last_id === url.searchParams.get("after_id") || page === 19)
      throw new ProviderError(
        "The provider returned an incomplete model list. Type the model ID instead.",
      );
    url.searchParams.set("after_id", data.last_id);
  }
  if (!ids.size) throw new ProviderError("No models found. Check access or enter a model ID manually.");
  return [...ids].sort();
}

export async function complete(config, messages, { maxTokens, timeout, signal, send = sendRequest }) {
  const claude = config.provider === "claude";
  const { chat } = endpoints(config);
  const opts = options(config, signal, timeout);
  const payload = { model: config.model, messages };
  if (claude) {
    if (messages[0].role === "system") {
      payload.system = messages[0].content;
      payload.messages = messages.slice(1);
    }
    payload.max_tokens = maxTokens;
  } else if (new URL(chat).hostname === "api.openai.com") {
    payload.max_completion_tokens = maxTokens;
  } else payload.max_tokens = maxTokens;
  const result = await send(chat, {
    ...opts,
    headers: { ...opts.headers, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!claude) return result?.choices?.[0]?.message?.content;
  if (Array.isArray(result?.content))
    return result.content
      .filter((part) => part?.type === "text")
      .map((part) => part.text)
      .join("");
}

export async function testConnection(config, signal) {
  const text = await complete(config, [{ role: "user", content: "Reply with just OK." }], {
    maxTokens: 128,
    timeout: 20000,
    signal,
  });
  if (typeof text !== "string" || !text.trim())
    throw new ProviderError("The model returned no text. Check the selected provider and model.");
}
export async function planWithAI(data, config, send = sendRequest, signal) {
  const input = parseBrief(data);
  const messages = [
    {
      role: "system",
      content: `Edit scenery in a tiled 3D adventure. Return only a JSON object with this structure: {"boundary":"indoor","palette":"polar","brightness":100,"props":[{"asset":"rack","x":3,"y":2,"turn":0}]}. Return the complete scene, preserving unrequested details. Boundary must be one of ${Object.keys(boundaries).join(", ")}. Use indoor for an enclosed building and day, sunset or night for outdoor parks. Palette must be one of ${Object.keys(palettes).join(", ")}. Brightness must be an integer 35–150. The floor grid uses rows y, columns x, zero-based. Dots are walkable, # is blocked or outside. Props may only use ${assets.join(", ")}. At most 100. For coordinates copy x,y from slots exactly, once per slot. Never place on a marker. turn is an integer from 0 to 3 facing south, east, north or west. All other tiles and interactions are fixed. Do not include code or explanations.`,
    },
    { role: "user", content: JSON.stringify(input) },
  ];
  for (let i = 0; i < 2; i++) {
    const answer = await complete(config, messages, { maxTokens: 4200, timeout: 45000, signal, send });
    try {
      return validPlan(JSON.parse(answer), input.slots);
    } catch {
      messages.push({
        role: "user",
        content:
          "Invalid scene. Retry using the exact JSON schema and unique coordinates from slots. Use fewer props if necessary.",
      });
    }
  }
  throw new ProviderError("The model returned two invalid layouts. The existing scene is unchanged.");
}

export async function designWithAI(data, config, signal, send = sendRequest) {
  const input = designBrief.parse(data);
  const messages = [
    {
      role: "system",
      content: `Design procedural 3D game assets. Reply only with {"looks":[...]} in input order, one complete appearance per item. Copy only the keys of each item's current appearance, preserving unrequested details. Use six-digit #RRGGBB colors. Player and character styles use these allowed values: ${JSON.stringify(characterFields)}. Challenge, boss and artifact styles use: ${JSON.stringify(objectFields)}. Do not include IDs, kind, scripts, locations, text, explanations or markdown.`,
    },
    { role: "user", content: JSON.stringify(input) },
  ];
  for (let i = 0; i < 2; i++) {
    const answer = await complete(config, messages, { maxTokens: 2300, timeout: 45000, signal, send });
    try {
      return validateLooks(JSON.parse(answer), input.items);
    } catch {
      messages.push({
        role: "user",
        content:
          "Invalid design. Return only the JSON looks array inside an object, same length and field names as the input appearances. Use listed values and hex colors.",
      });
    }
  }
  throw new ProviderError("The model returned two invalid designs. Your current designs are unchanged.");
}
