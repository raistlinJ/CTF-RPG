import React, { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";
import {
  isPerson,
  kindLabels,
  characterFields,
  objectFields,
  personColors,
  objectColors,
  objectPreset,
  personPresets,
} from "../../lib/asset-design.mjs";
import { groupsFor, validateLooks } from "./designs.mjs";
import { ModelPreview } from "./model-preview.jsx";

const title = (s) => (s === "hairColor" ? "Hair color" : s[0].toUpperCase() + s.slice(1));
export default function AssetDesigner({ targets, initial, designs, ai, onApply, onClose, onSettings }) {
  const [key, setKey] = useState(initial || targets[0].key);
  const [draft, setDraft] = useState(designs);
  const [mode, setMode] = useState("manual");
  const [scope, setScope] = useState("one");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);
  const target = targets.find((t) => t.key === key);
  const person = isPerson(target.kind);
  const look = draft[key] || target.suggestion;
  const missing = targets.filter((t) => !draft[t.key]);
  const changed = targets.filter((t) => draft[t.key] !== designs[t.key]);
  const groups =
    scope === "world"
      ? groupsFor(targets)
      : [
          {
            keys:
              scope === "one" ? [key] : targets.filter((t) => t.kind === target.kind).map((t) => t.key),
            kind: target.kind,
            current: look,
          },
        ];
  const count = groups.reduce((n, g) => n + g.keys.length, 0);
  const groupCount = Math.ceil(groups.length / 6);
  function update(next) {
    setMessage("");
    setError("");
    const edits = { ...draft };
    if (next) edits[key] = next;
    else delete edits[key];
    setDraft(edits);
  }
  async function generate() {
    const controller = new AbortController();
    abort.current = controller;
    const next = { ...draft };
    setError("");
    setMessage("");
    try {
      for (let i = 0; i < groups.length; i += 6) {
        setBusy("Designing " + (i / 6 + 1) + " / " + groupCount);
        const batch = groups.slice(i, i + 6);
        const items = batch.map(({ kind, current }) => ({ kind, current }));
        const res = await fetch("/api/studio/design", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ instruction: prompt, items }),
        });
        const data = await res.json();
        if (!res.ok) throw Error(data.error || "Design request failed.");
        const { looks } = validateLooks(data, items);
        batch.forEach((group, index) => group.keys.forEach((k) => (next[k] = looks[index])));
      }
      if (!controller.signal.aborted) {
        setDraft(next);
        setMessage("Preview ready. Review or refine the design before applying.");
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message);
    } finally {
      abort.current = null;
      setBusy("");
    }
  }
  return (
    <>
      <fieldset className="asset-editor" disabled={!!busy}>
        <div className="asset-left">
          <label>
            Game asset
            <select
              aria-label="Game asset"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setError("");
              }}
            >
              {Object.entries(kindLabels).map(([kind, label]) => {
                const group = targets.filter((t) => t.kind === kind);
                return (
                  group.length > 0 && (
                    <optgroup key={kind} label={label}>
                      {group.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.name}
                          {t.room ? " · " + t.room : ""}
                          {draft[t.key] !== designs[t.key] ? " *" : ""}
                        </option>
                      ))}
                    </optgroup>
                  )
                );
              })}
            </select>
          </label>
          <ModelPreview look={look} />
          <div className="row">
            <h3>{kindLabels[target.kind]}</h3>
            <small>
              {!draft[key]
                ? "Suggested design"
                : draft[key] !== designs[key]
                  ? "Edited"
                  : "Saved design"}
            </small>
          </div>
          {designs[key] && !draft[key] && (
            <p className="warn">
              The original game marker will return when you apply changes. The preview shows a
              suggestion.
            </p>
          )}
          <p>
            {
              {
                artifact: "Hidden until discovered. This preview shows its revealed appearance.",
                player:
                  "This appearance follows the player across rooms. Applying it also selects this role for the walkthrough.",
                character: "Dialogue and interaction range stay unchanged.",
                challenge: "The challenge keeps its location, answers and rewards.",
                boss: "The original boss footprint and scoring stay unchanged.",
              }[target.kind]
            }
          </p>
          {mode === "manual" && missing.length > 0 && (
            <button
              className="fill-designs"
              onClick={() => {
                setDraft({ ...draft, ...Object.fromEntries(missing.map((t) => [t.key, t.suggestion])) });
                setMessage("");
                setError("");
              }}
            >
              <Sparkles />
              Fill {missing.length} missing {missing.length === 1 ? "design" : "designs"} offline
            </button>
          )}
        </div>
        <div className="asset-right">
          <nav className="asset-tabs">
            <button className={mode === "manual" ? "active" : ""} onClick={() => setMode("manual")}>
              <SlidersHorizontal />
              Customize
            </button>
            <button className={mode === "ai" ? "active" : ""} onClick={() => setMode("ai")}>
              <Sparkles />
              Design with AI
            </button>
          </nav>
          {mode === "manual" ? (
            <>
              {person && (
                <div className="asset-presets">
                  {Object.entries(personPresets).map(([name, preset]) => (
                    <button key={name} onClick={() => update(preset)}>
                      <i style={{ background: preset.primary }} />
                      {name}
                    </button>
                  ))}
                </div>
              )}
              <div className="asset-fields">
                {Object.entries(person ? characterFields : objectFields).map(([field, choices]) => (
                  <label key={field}>
                    {title(field)}
                    <select
                      aria-label={title(field)}
                      value={look[field]}
                      onChange={(e) =>
                        update(
                          field === "model"
                            ? objectPreset(e.target.value)
                            : { ...look, [field]: e.target.value },
                        )
                      }
                    >
                      {choices.map((value) => (
                        <option key={value} value={value}>
                          {title(value)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="asset-colors">
                {(person ? personColors : objectColors).map((field) => (
                  <label key={field}>
                    <input
                      type="color"
                      value={look[field]}
                      onChange={(e) => update({ ...look, [field]: e.target.value })}
                    />
                    {title(field)}
                  </label>
                ))}
              </div>
              <div className="asset-reset">
                <button className="subtle" onClick={() => update(target.suggestion)}>
                  Use suggestion
                </button>
                <button className="subtle" disabled={!draft[key]} onClick={() => update(null)}>
                  <RotateCcw />
                  Use original
                </button>
              </div>
            </>
          ) : (
            <>
              <label>
                Design scope
                <select value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="one">This asset</option>
                  <option value="kind">Every {kindLabels[target.kind].toLowerCase()} in the game</option>
                  <option value="world">Entire cast and all interactive objects</option>
                </select>
              </label>
              <label>
                Describe the look
                <textarea
                  rows={4}
                  maxLength={1200}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={
                    scope === "world"
                      ? "Create a polar research station with white lab coats, navy uniforms and teal equipment."
                      : person
                        ? "White lab coat, swept brown hair, glasses and an ID badge."
                        : "A brushed steel safe with a bright cyan keypad."
                  }
                />
              </label>
              <p>
                {scope === "world"
                  ? "Uses local suggestions as starting points. Similar roles and objects share a design. "
                  : scope === "kind"
                    ? "Applies one shared design to this category. "
                    : ""}
                Only your prompt, asset categories and visual settings go to the model.
              </p>
              {ai.enabled ? (
                <>
                  <small>
                    {ai.model} · Up to {groupCount * 2} requests including retries. Charges may apply.
                  </small>
                  <button className="primary" disabled={!prompt.trim()} onClick={generate}>
                    <Sparkles />
                    Preview {count} {count === 1 ? "design" : "designs"}
                  </button>
                </>
              ) : (
                <>
                  <p>Connect a model to generate designs.</p>
                  <button disabled={!!changed.length} onClick={() => onSettings(key)}>
                    Model settings
                  </button>
                  {changed.length > 0 && <small>Apply your edits before opening settings.</small>}
                </>
              )}
              {error && <p role="alert">{error}</p>}
              {message && (
                <p className="success" role="status">
                  {message}
                </p>
              )}
            </>
          )}
        </div>
      </fieldset>
      <div className="asset-actions">
        {busy ? (
          <>
            <p role="status">
              <LoaderCircle className="spin" /> {busy}
            </p>
            <button onClick={() => abort.current?.abort()}>Cancel generation</button>
          </>
        ) : (
          <>
            <small>
              {changed.length
                ? changed.length + " changed · * marks edits"
                : "Preview only until applied"}
            </small>
            <button className="subtle" onClick={onClose}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() =>
                onApply(changed.length || draft[key] ? draft : { ...draft, [key]: look }, target)
              }
            >
              <Check />
              {changed.length
                ? "Apply changes"
                : draft[key]
                  ? target.kind === "player"
                    ? "Use in walkthrough"
                    : "Done"
                  : "Apply suggestion"}
            </button>
          </>
        )}
      </div>
    </>
  );
}
