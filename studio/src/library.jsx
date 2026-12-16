import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Upload,
  Box,
  Download,
  Plug,
  Trash2,
  RotateCcw,
  Check,
  LoaderCircle,
  Unlink,
  Layers,
  Blocks,
} from "lucide-react";
import { ModelPreview } from "./model-preview.jsx";
import { blueprints } from "./blueprints.mjs";
import { digest } from "./project.mjs";
import { inspectGLB } from "../../lib/glb.mjs";
import { GLB_FILE_LIMIT } from "../../lib/pack-limits.mjs";
import { parseModel, disposeModel } from "../../lib/imported-model.mjs";
import { assets, librarySchema } from "../../lib/studio-scene.mjs";
import { kindLabels } from "../../lib/asset-design.mjs";
import "./library.css";

const defaults = { scale: 1, yaw: 0, lift: 0, x: 0, z: 0, clip: 0 };
const dimensions = [
  ["scale", "Scale", 0.1, 3, 0.05],
  ["yaw", "Rotation", -180, 180, 5],
  ["lift", "Height", -0.5, 1, 0.025],
  ["x", "Side offset", -0.5, 0.5, 0.025],
  ["z", "Depth offset", -0.5, 0.5, 0.025],
];
async function request(action, body, signal) {
  const r = await fetch("/api/studio/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (r.ok && r.headers.get("content-type") === "model/gltf-binary")
    return new Uint8Array(await r.arrayBuffer());
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Restart Studio to enable Blender.");
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
}

export function AssetLibrary({ library, media, targets, room, scene, initial, ai, save, close }) {
  const choices = useMemo(() => {
    const active = [
      ...targets.map((t) => ({
        key: t.key,
        label: [kindLabels[t.kind], t.room, t.name].filter(Boolean).join(" · "),
      })),
      ...assets.map((a) => ({ key: "prop:" + a, label: "All rooms · Every " + a })),
      ...scene.props.map((p) => ({
        key: `prop:${room.id}:${p.x}:${p.y}`,
        parent: "prop:" + p.asset,
        label: `${room.name} · ${p.asset} at ${p.x}, ${p.y}`,
      })),
    ];
    // Keep overrides accessible after regenerating a room or removing a prop.
    const known = new Set(active.map((a) => a.key));
    for (const key of Object.keys(library.bindings)) {
      if (!known.has(key)) active.push({ key, label: "Saved assignment · " + key });
    }
    return active;
  }, [targets, scene, room, library]);
  const [target, setTarget] = useState(choices.find((t) => t.key === initial)?.key || choices[0].key);
  const [draft, setDraft] = useState(library),
    [files, setFiles] = useState(media);
  function bindingFor(key) {
    const parent = choices.find((choice) => choice.key === key)?.parent;
    return draft.bindings[key] || draft.bindings[parent];
  }
  const [src, setSrc] = useState(() => bindingFor(target)?.src || library.items[0]?.src || "");
  const [tab, setTab] = useState("Models"),
    [port, setPort] = useState(9876);
  const [base, setBase] = useState("Field terminal"),
    [instruction, setInstruction] = useState("");
  const [previous, setPrevious] = useState(null),
    [refine, setRefine] = useState(false);
  const [settings, setSettings] = useState(() => bindingFor(target) || defaults);
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  const item = draft.items.find((a) => a.src === src);
  const stats = useMemo(() => (src ? inspectGLB(files[src]) : null), [src, files]);
  const look = useMemo(() => ({ ...settings, src }), [settings, src]);
  const assigned = draft.bindings[target];
  const modelName = (path) => draft.items.find((i) => i.src === path)?.name;
  const uses = Object.values(draft.bindings).filter((b) => b.src === src).length;
  function select(path, key = target) {
    setSrc(path);
    const fit = bindingFor(key);
    setSettings(fit?.src === path ? fit : defaults);
    setError("");
    setStatus("");
  }
  async function task(title, fn) {
    if (busy) return;
    setError("");
    setStatus("");
    setBusy(title);
    const ctl = new AbortController();
    controller.current = ctl;
    try {
      await fn(ctl.signal);
    } catch (e) {
      if (!ctl.signal.aborted) setError(e.issues?.[0]?.message || e.message);
    } finally {
      setBusy("");
    }
  }
  async function add(bytes, name) {
    const path = "/api/assets/" + (await digest(bytes)) + ".glb";
    if (modelName(path)) {
      select(path);
      setStatus("Already in the library. Selected the existing model.");
      setTab("Models");
      return;
    }
    const next = librarySchema.parse({
      ...draft,
      items: [...draft.items, { name: name.slice(0, 100), src: path }],
    });
    const parsed = await parseModel(bytes);
    disposeModel(parsed);
    setFiles({ ...files, [path]: bytes });
    setDraft(next);
    select(path);
    setTab("Models");
    setStatus("Model added. Assign it to a target or save it for later.");
  }
  function withBinding(binding) {
    const bindings = { ...draft.bindings };
    if (binding) bindings[target] = binding;
    else delete bindings[target];
    return { ...draft, bindings };
  }
  function editBinding(binding) {
    setDraft(withBinding(binding));
    setStatus(
      binding ? "Assigned to " + choices.find((t) => t.key === target).label : "Assignment cleared.",
    );
  }
  function build(useAI) {
    task(useAI ? "Designing model…" : "Building in Blender…", async (signal) => {
      const parts = useAI
        ? (
            await request(
              "blueprint",
              { instruction, current: refine && previous ? previous : blueprints[base] },
              signal,
            )
          ).parts
        : blueprints[base];
      setBusy("Building in Blender…");
      const bytes = await request("blender", { action: "build", parts }, signal);
      await add(bytes, useAI ? "Custom " + base : base);
      setPrevious(parts);
      setRefine(true);
    });
  }
  const modified =
    assigned?.src === src &&
    dimensions
      .map(([k]) => k)
      .concat("clip")
      .some((k) => look[k] !== assigned[k]);
  const tabs = ["Models", "Blender"];
  return (
    <div className="library">
      <div className="lib-view">
        {item ? (
          <ModelPreview key={src} look={look} media={files} />
        ) : (
          <div className="lib-empty">
            <Blocks />
            <strong>Bring a model into your world</strong>
            <p>Import a GLB or create a model with Blender.</p>
          </div>
        )}
        {item && (
          <>
            <div className="row">
              <strong>{item.name}</strong>
              <span className="count">{uses} linked</span>
            </div>
            <div className="lib-stats">
              {stats.triangles.toLocaleString()} triangles · {stats.textures} textures ·{" "}
              {stats.clips.length} animations · {(files[src].length / 1048576).toFixed(2)} MB
            </div>
            <div className="row">
              <button
                onClick={() => {
                  const a = document.createElement("a"),
                    url = URL.createObjectURL(new Blob([files[src]], { type: "model/gltf-binary" }));
                  a.href = url;
                  a.download = item.name + ".glb";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                }}
              >
                <Download />
                Download GLB
              </button>
              <button
                disabled={!!uses || !!busy}
                title={uses ? "Unlink this model from targets first" : "Remove from project"}
                onClick={() => {
                  const items = draft.items.filter((i) => i.src !== src);
                  setDraft({ ...draft, items });
                  select(items[0]?.src || "");
                }}
              >
                <Trash2 />
                Remove
              </button>
            </div>
          </>
        )}
      </div>
      <div className="lib-panel">
        <div className="lib-tabs">
          {tabs.map((name, i) => (
            <button
              key={name}
              disabled={!!busy}
              aria-pressed={tab === name}
              onClick={() => {
                setTab(name);
                setStatus("");
                setError("");
              }}
            >
              {i ? <Plug /> : <Layers />}
              {name}
              {i ? "" : " (" + draft.items.length + ")"}
            </button>
          ))}
        </div>
        {tab === "Models" ? (
          <>
            <label className="lib-upload">
              <Upload />
              Import GLB
              <input
                aria-label="Import GLB"
                type="file"
                accept=".glb,model/gltf-binary"
                disabled={!!busy}
                onChange={(e) => {
                  const file = e.target.files[0];
                  e.target.value = "";
                  if (file)
                    task("Checking model…", async () => {
                      if (file.size > GLB_FILE_LIMIT) throw Error("Choose a file up to 16 MB.");
                      await add(
                        new Uint8Array(await file.arrayBuffer()),
                        file.name.replace(/\.glb$/i, "").trim() || "Imported model",
                      );
                    });
                }}
              />
            </label>
            {!item ? (
              <>
                <p>
                  Choose a binary glTF 2.0 file with embedded textures and animations, up to 16 MB.
                  Imported models travel with your game ZIP.
                </p>
                <button onClick={() => setTab("Blender")}>
                  <Box />
                  Build a starter model
                </button>
              </>
            ) : (
              <>
                <label>
                  Library model
                  <select
                    aria-label="Library model"
                    value={src}
                    onChange={(e) => select(e.target.value)}
                  >
                    {draft.items.map((i) => (
                      <option key={i.src} value={i.src}>
                        {i.name} · {i.src.slice(12, 18)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Assign to
                  <select
                    aria-label="Assign to"
                    value={target}
                    onChange={(e) => {
                      const key = e.target.value;
                      setTarget(key);
                      select(bindingFor(key)?.src || src, key);
                    }}
                  >
                    {choices.map((t) => (
                      <option key={t.key} value={t.key}>
                        {draft.bindings[t.key] ? "✓ " : ""}
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                {assigned && (
                  <div className="row lib-linked">
                    <span>{modelName(assigned.src)}</span>
                    <button onClick={() => editBinding(null)}>
                      <Unlink />
                      Unlink
                    </button>
                  </div>
                )}
                <div className="row">
                  <h3>Fit to tile</h3>
                  <button className="subtle" onClick={() => setSettings(defaults)}>
                    <RotateCcw />
                    Reset fit
                  </button>
                </div>
                {dimensions.map(([key, name, min, max, step]) => (
                  <label className="lib-range" key={key}>
                    {name}
                    <input
                      aria-label={name}
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={settings[key]}
                      onChange={(e) => {
                        setSettings({ ...settings, [key]: Number(e.target.value) });
                        setStatus("");
                      }}
                    />
                    <output>
                      {+settings[key].toFixed(3)}
                      {key === "yaw" ? "°" : key === "scale" ? "×" : ""}
                    </output>
                  </label>
                ))}
                {!!stats.clips.length && (
                  <label>
                    Animation
                    <select
                      aria-label="Animation"
                      value={settings.clip}
                      onChange={(e) => setSettings({ ...settings, clip: +e.target.value })}
                    >
                      <option value={-1}>Still</option>
                      {stats.clips.map((c, i) => (
                        <option key={i} value={i}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p>
                  Collision and interaction stay on the original tiles. Individual placements override
                  scenery types.
                </p>
                <button
                  className="primary"
                  disabled={!!busy || (assigned?.src === src && !modified)}
                  onClick={() => editBinding(look)}
                >
                  <Check />
                  {assigned?.src === src ? (modified ? "Update fit" : "Assigned") : "Assign model"}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <div className="row">
              <h3>Local Blender</h3>
              <button
                disabled={!!busy}
                onClick={() =>
                  task("Checking Blender…", async (signal) =>
                    setStatus((await request("blender", { action: "check" }, signal)).version),
                  )
                }
              >
                Test Blender
              </button>
            </div>
            <label>
              Starter model
              <select
                aria-label="Starter model"
                value={base}
                onChange={(e) => {
                  setBase(e.target.value);
                  setRefine(false);
                }}
              >
                {Object.keys(blueprints).map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </label>
            <button disabled={!!busy} className="primary" onClick={() => build(false)}>
              <Box />
              Build in Blender
            </button>
            <label>
              AI model instructions
              <textarea
                rows="3"
                value={instruction}
                maxLength={1200}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="Turn this terminal into a brass console with two amber screens."
              />
            </label>
            {previous && (
              <label className="lib-refine">
                <input type="checkbox" checked={refine} onChange={(e) => setRefine(e.target.checked)} />
                Refine last build
              </label>
            )}
            <button disabled={!!busy || !instruction.trim() || !ai.enabled} onClick={() => build(true)}>
              Generate with AI
            </button>
            <p>
              {ai.enabled
                ? "Only these instructions and shape settings go to " + ai.model + "."
                : "Configure Model settings in AI designer for prompt generation. Starter models work offline."}
            </p>
            <hr />
            <h3>Blender Lab MCP add-on</h3>
            <p>
              Start the add-on in Blender and select objects in Object Mode. Studio reads your selection
              on this computer.
            </p>
            <div className="row">
              <label className="lib-port">
                Port
                <input
                  type="number"
                  min="1024"
                  max="65535"
                  value={port}
                  onChange={(e) => setPort(+e.target.value)}
                />
              </label>
              <button
                disabled={!!busy}
                onClick={() =>
                  task("Connecting…", async (signal) => {
                    const r = await request("blender", { action: "connect", port }, signal);
                    setStatus("Blender " + r.version + " · " + r.selected + " selected.");
                  })
                }
              >
                Test connection
              </button>
            </div>
            <button
              disabled={!!busy}
              onClick={() =>
                task("Reading selection…", async (signal) =>
                  add(
                    await request("blender", { action: "selection", port }, signal),
                    "Blender selection",
                  ),
                )
              }
            >
              Import selection
            </button>
          </>
        )}
        {busy && (
          <div className="progress">
            <LoaderCircle className="spin" />
            {busy}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {status && (
          <p role="status" className="lib-ok">
            {status}
          </p>
        )}
      </div>
      <div className="lib-actions">
        <small>
          {modified
            ? "Saving will apply the changed fit."
            : "Models and assignments are saved with the 3D game ZIP."}
        </small>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={!!busy}
          onClick={() => save(modified ? withBinding(look) : draft, files, target)}
        >
          Save library
        </button>
      </div>
    </div>
  );
}
