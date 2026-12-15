import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ListRestart, LoaderCircle, PlugZap, Save, ShieldCheck } from "lucide-react";

const defaults = { openai: "https://api.openai.com/v1", claude: "https://api.anthropic.com/v1" };

async function request(action, signal, body) {
  const response = await fetch("/api/studio/" + action, {
    signal,
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Restart the Studio server to load model settings.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Could not load model settings.");
  return result;
}

function ModelPicker({ models, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [filter, setFilter] = useState("");
  const input = useRef(null);
  const options = models.filter((m) => m.toLowerCase().includes(filter.toLowerCase()));
  const expanded = open && options.length > 0;
  function showAll() {
    setFilter("");
    setOpen(true);
    setActive(Math.max(0, models.indexOf(value)));
  }
  function choose(id) {
    onChange(id);
    setOpen(false);
  }
  useEffect(() => {
    if (expanded)
      document.getElementById("model-option-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, expanded]);
  function onKeyDown(e) {
    if (!models.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!expanded) showAll();
      else setActive((active + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (e.key === "Enter" && expanded) {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape" && expanded) {
      e.preventDefault();
      setOpen(false);
    }
  }
  return (
    <div className="model-picker">
      <input
        id="model-id"
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        placeholder="Select or type a model ID"
        maxLength={256}
        aria-expanded={expanded}
        aria-controls="model-options"
        aria-autocomplete="list"
        aria-activedescendant={expanded ? "model-option-" + active : undefined}
        onFocus={showAll}
        onClick={showAll}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          onChange(e.target.value);
          setFilter(e.target.value);
          setActive(0);
          setOpen(true);
        }}
      />
      {!!models.length && (
        <button
          type="button"
          className="picker-arrow"
          tabIndex={-1}
          aria-label="Show models"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            input.current.focus();
            if (expanded) setOpen(false);
            else showAll();
          }}
        >
          <ChevronDown />
        </button>
      )}
      <div role="listbox" id="model-options" aria-label="Available models" hidden={!expanded}>
        {expanded &&
          options.map((id, i) => (
            <button
              type="button"
              key={id}
              id={"model-option-" + i}
              role="option"
              tabIndex={-1}
              aria-selected={id === value}
              className={active === i ? "highlight" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(id)}
            >
              {id}
              {value === id && <Check />}
            </button>
          ))}
      </div>
    </div>
  );
}

export default function ModelSettings({ onSaved, onClose }) {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const controller = useRef(null);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    request("settings", abort.signal)
      .then((s) => {
        setSaved(s);
        setForm({
          provider: s.provider,
          url: s.url || defaults[s.provider],
          model: s.model,
          verifySSL: s.verifySSL,
          token: "",
          keepKey: s.hasKey,
        });
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => controller.current?.abort();
  }, []);

  function update(patch, resetModels = false) {
    setError("");
    setMessage("");
    if (resetModels) setModels([]);
    setForm({ ...form, ...patch });
  }
  async function action(type) {
    const abort = new AbortController();
    controller.current = abort;
    setBusy(type);
    setError("");
    setMessage("");
    if (type === "models") setModels([]);
    try {
      const result = await request(type, abort.signal, {
        ...form,
        keepKey: form.keepKey && !form.token,
      });
      if (abort.signal.aborted) return;
      if (type === "settings") {
        onSaved(result);
        return;
      }
      if (type === "models") {
        setModels(result.models);
        setMessage(
          result.models.length +
            " model" +
            (result.models.length === 1 ? "" : "s") +
            " available. Select one or type an ID.",
        );
      } else setMessage("Connected. " + form.model + " responded successfully.");
    } catch (e) {
      if (!abort.signal.aborted) setError(e.message);
    } finally {
      if (!abort.signal.aborted) setBusy("");
    }
  }
  if (!form) return error ? <p role="alert">{error}</p> : <p role="status">Loading settings…</p>;
  const https = /^https:/i.test(form.url.trim());
  const canUseSaved = saved.hasKey && form.provider === saved.provider && form.url.trim() === saved.url;
  const ready = form.url.trim() && form.model.trim();
  const icon = (name, Icon) => (busy === name ? <LoaderCircle className="spin" /> : <Icon />);
  return (
    <fieldset className="model-settings" disabled={!!busy}>
      <div className="model-field">
        <label htmlFor="model-provider">Provider</label>
        <select
          id="model-provider"
          value={form.provider}
          onChange={(e) => {
            const provider = e.target.value;
            const original = provider === saved.provider;
            update(
              {
                provider,
                url: original && saved.url ? saved.url : defaults[provider],
                verifySSL: original ? saved.verifySSL : true,
                model: original ? saved.model : "",
                token: "",
                keepKey: original && saved.hasKey,
              },
              true,
            );
          }}
        >
          <option value="openai">OpenAI-compatible</option>
          <option value="claude">Claude</option>
        </select>
      </div>
      <div className="model-field">
        <label htmlFor="model-url">API URL</label>
        <input
          id="model-url"
          type="url"
          autoComplete="off"
          spellCheck={false}
          value={form.url}
          placeholder={defaults[form.provider]}
          maxLength={2048}
          onChange={(e) =>
            update(
              {
                url: e.target.value,
                verifySSL: true,
                keepKey:
                  saved.hasKey &&
                  form.provider === saved.provider &&
                  e.target.value.trim() === saved.url,
                token: "",
              },
              true,
            )
          }
        />
        <small>
          Use the API base URL or the full {form.provider === "claude" ? "Messages" : "Chat Completions"}{" "}
          URL.
        </small>
      </div>
      <label className="ssl-toggle">
        <ShieldCheck />
        Validate SSL certificate
        <input
          type="checkbox"
          role="switch"
          checked={form.verifySSL}
          disabled={!https}
          onChange={(e) => update({ verifySSL: e.target.checked })}
        />
      </label>
      {https && !form.verifySSL && (
        <p className="warn">
          The server’s identity won’t be verified. Only use this with a trusted test endpoint.
        </p>
      )}
      {/^http:/i.test(form.url.trim()) && (
        <p className="warn">HTTP sends requests and keys without encryption.</p>
      )}
      <div className="model-field">
        <div className="row">
          <label htmlFor="model-key">API key</label>
          {canUseSaved && !form.token && (
            <button
              type="button"
              className="subtle"
              onClick={() => update({ keepKey: !form.keepKey }, true)}
            >
              {form.keepKey ? "Remove key" : "Keep saved key"}
            </button>
          )}
        </div>
        <input
          id="model-key"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          maxLength={4096}
          value={form.token}
          placeholder={form.keepKey ? "Key retained · type to replace" : "Optional for local providers"}
          onChange={(e) => update({ token: e.target.value }, true)}
        />
        <small>
          {form.token
            ? "Saved keys are stored in a private file on the Studio server."
            : canUseSaved && !form.keepKey
              ? "Saving will disconnect the previous key."
              : "Keys stay out of project exports."}
        </small>
      </div>
      <div className="model-field">
        <label htmlFor="model-id">Model</label>
        <div className="model-row">
          <ModelPicker value={form.model} models={models} onChange={(model) => update({ model })} />
          <button type="button" onClick={() => action("models")} disabled={!form.url.trim()}>
            {icon("models", ListRestart)}Fetch models
          </button>
        </div>
      </div>
      <small>
        Test connection sends a short prompt to the selected model. Provider charges may apply.
      </small>
      {error && <p role="alert">{error}</p>}
      {message && (
        <div className="success" role="status">
          <Check />
          {message}
        </div>
      )}
      <div className="model-actions">
        <button type="button" disabled={!ready} onClick={() => action("test")}>
          {icon("test", PlugZap)}Test connection
        </button>
        <button type="button" className="subtle" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={!ready} onClick={() => action("settings")}>
          {icon("settings", Save)}Save
        </button>
      </div>
    </fieldset>
  );
}
