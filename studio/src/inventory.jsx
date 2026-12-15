import React, { useState } from "react";
import { Backpack, Check, Diamond, KeyRound, LockOpen, RotateCcw, WandSparkles } from "lucide-react";
import { KEY_PALETTE, normalizeIncantation } from "../../lib/inventory-data.mjs";
import { acceptsLock } from "./walkthrough.mjs";
import "./inventory.css";

function Key({ color }) {
  return (
    <>
      <KeyRound style={{ color: KEY_PALETTE[color] }} />
      {color} key
    </>
  );
}

export function Rewards({ items, concealPhrases = false }) {
  const n = items.incantations.length;
  return (
    <div className="bag-items">
      {items.keys.map((color) => (
        <span key={color}>
          <Key color={color} />
        </span>
      ))}
      {concealPhrases
        ? n > 0 && (
            <span>
              <WandSparkles />
              {n} incantation{n !== 1 && "s"}
            </span>
          )
        : items.incantations.map((phrase) => (
            <span key={"phrase:" + phrase}>
              <WandSparkles />
              {phrase}
            </span>
          ))}
    </div>
  );
}

export function Inventory({ items, run, engine, toggleRewards, reset, close }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="bag">
      <div className="bag-head">
        <Backpack />
        <div>
          <strong>Walkthrough only</strong>
          <p>
            {items.solves} simulated solve{items.solves !== 1 && "s"} · {run.unlocked.length} open route
            {run.unlocked.length !== 1 && "s"}
          </p>
        </div>
      </div>
      <section>
        <h3>
          <KeyRound />
          Keys and incantations{" "}
          <span className="count">{items.keys.length + items.incantations.length}</span>
        </h3>
        {items.keys.length || items.incantations.length ? (
          <Rewards items={items} />
        ) : (
          <p>
            Inspect a challenge with Enter and choose <b>Simulate solve</b> to collect its rewards.
          </p>
        )}
      </section>
      <section>
        <h3>
          <Diamond />
          Discovered artifacts <span className="count">{items.artifacts.length}</span>
        </h3>
        {items.artifacts.length ? (
          items.artifacts.map((a) => (
            <details key={a.id}>
              <summary>
                {a.name} <small>{engine.mapName(a.map)}</small>
              </summary>
              <p className="dialogue">{a.nodes.find((n) => n.id === run.visits.get(a.id))?.text}</p>
            </details>
          ))
        ) : (
          <p>Stand on a hidden artifact and press Enter to discover it.</p>
        )}
      </section>
      <label className="bag-toggle">
        <input type="checkbox" checked={run.allRewards} onChange={toggleRewards} />
        Test with all rewards
      </label>
      <p>
        {run.allRewards
          ? "All visible challenge rewards are available. Turn this off to keep only earned items. Open routes stay open."
          : "Temporarily add every key and phrase from visible challenges without solving them."}
      </p>
      {confirm ? (
        <div className="bag-confirm">
          <p>
            Clear preview solves, items, conversations and open routes, then return to the starting room?
            Your project stays unchanged.
          </p>
          <div className="row">
            <button onClick={() => setConfirm(false)}>Cancel</button>
            <button className="primary" onClick={reset}>
              Reset and restart
            </button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button onClick={() => setConfirm(true)}>
            <RotateCcw />
            Reset preview
          </button>
          <button className="primary" onClick={close}>
            Continue exploring
          </button>
        </div>
      )}
    </div>
  );
}

export function RouteLock({ door, destination, items, open }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const { lock } = door;
  const key = lock.type === "key";
  function choose(next) {
    setValue(next);
    setError("");
  }
  const options = key
    ? items.keys
    : items.incantations.filter((p) => normalizeIncantation(p).includes(normalizeIncantation(value)));
  return (
    <form
      className="bag route-lock"
      onSubmit={(e) => {
        e.preventDefault();
        if (acceptsLock(lock, items, value)) open(false);
        else
          setError(
            key ? "That key doesn't fit this lock." : "That incantation doesn't open this portal.",
          );
      }}
    >
      <p>
        {destination} requires{" "}
        {key ? "a " + lock.color + " key." : "an incantation. Choose a learned phrase or enter one."}
      </p>
      {!key && (
        <label>
          Incantation
          <input
            value={value}
            placeholder="Search or enter a phrase"
            maxLength={80}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
      )}
      {!!options.length && (
        <div className="bag-items">
          {options.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={value === option}
              onClick={() => choose(option)}
            >
              {key ? <Key color={option} /> : option}
              {value === option && <Check />}
            </button>
          ))}
        </div>
      )}
      {key && !items.keys.includes(lock.color) && <p>You haven’t collected the {lock.color} key yet.</p>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!value.trim()}>
        <LockOpen />
        {key ? "Use selected key" : "Submit incantation"}
      </button>
      <button type="button" onClick={() => open(true)}>
        Bypass lock for preview
      </button>
      <small>Both options keep this route open until you reset the preview.</small>
    </form>
  );
}
