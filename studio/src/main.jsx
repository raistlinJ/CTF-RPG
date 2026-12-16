import React, { useState, useMemo, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Palette,
  Diamond,
  UserRound,
  Layers,
  Boxes,
  Upload,
  Download,
  Undo2,
  Redo2,
  PanelLeft,
  PanelRight,
  Search,
  Map as MapIcon,
  SlidersHorizontal,
  Sparkles,
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  X,
  Box,
  Sun,
  CircleAlert,
  Trash2,
  RotateCw,
  ArrowUpRight,
  LoaderCircle,
  WandSparkles,
  FolderOpen,
  Eye,
  FileArchive,
  Settings2,
  Orbit,
  Lock,
  Grid2X2,
} from "lucide-react";
import { Inventory, Rewards, RouteLock } from "./inventory.jsx";
import { completeChallenge, newRun, previewInventory, previewMap, visitEntity } from "./walkthrough.mjs";
import { demo } from "./demo.mjs";
import { compile, audit } from "./project.mjs";
import ModelSettings from "./model-settings.jsx";
import { brief, validPlan } from "./ai.mjs";
import { assets, directions, generateScene, key, palettes } from "../../lib/studio-scene.mjs";
import { entityInInteractionRange } from "../../lib/non-player-entities.mjs";
import { challengeDistance } from "../../lib/challenge-icon.mjs";
import { Blueprint, Stage, types } from "./viewport.jsx";
import "@fontsource-variable/inter/index.css";
import "./studio.css";
import "./asset-designer.css";
import { designTargets } from "./designs.mjs";
import { targetKey } from "../../lib/asset-design.mjs";
import { WorldBoundary, SkyUpload } from "./boundary.jsx";
import { AssetLibrary } from "./library.jsx";
import AssetDesigner from "./asset-designer.jsx";

function runWorker(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
    worker.onerror = () => {
      worker.terminate();
      reject(Error("Could not process this project. Check the ZIP format and size."));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    worker.postMessage(data, data.files?.map((a) => a.buffer) || []);
  });
}
function Modal({ title, onClose, children, onKeyDown }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-inner">
        <div className="row">
          <h2>{title}</h2>
          <button className="square" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
const labelFor = (a) => (a.kind === "slot" ? "Empty slot" : a.kind === "prop" ? a.asset : a.name);
function Interaction({ item, close, solve, previous }) {
  const [node, setNode] = useState(item.restartable === false && previous ? previous : item.startNode);
  const current = item.nodes?.find((n) => n.id === node);
  const finish = () => close(current);
  const readOnly = item.restartable === false && previous;
  return (
    <Modal title={item.name} onClose={finish}>
      <p className="code">
        {types[item.kind][0]} {item.kind === "challenge" && " · " + item.points + " points"}
      </p>
      <p className="dialogue">{current?.text || item.text}</p>
      {!readOnly &&
        current?.choices.map((c) => (
          <button key={c.id} onClick={() => setNode(c.to)}>
            {c.label}
            <ChevronRight />
          </button>
        ))}
      {item.kind === "challenge" && (
        <>
          <p>Simulate a full solve without submitting an answer or changing real scores.</p>
          {!!(item.rewards.keys.length + item.rewards.incantations.length) && (
            <Rewards items={item.rewards} concealPhrases />
          )}
          <button className="primary" onClick={solve}>
            <CheckCircle2 />
            Simulate solve
          </button>
        </>
      )}
      {(!current?.choices.length || readOnly) && (
        <button className={item.kind === "challenge" ? "" : "primary"} onClick={finish}>
          Continue exploring
        </button>
      )}
    </Modal>
  );
}
function Studio() {
  const [project, setProject] = useState(demo);
  const { game } = project;
  const model = useMemo(() => compile(game), [game]);
  const { maps, engine } = model;
  const issues = useMemo(() => audit(model), [model]);
  const start = game.theme.world.startMap;
  const [place, setPlace] = useState(() => ({ map: start, pos: engine.mapInfo(start).spawn }));
  const map = engine.mapInfo(place.map) ? maps.find((m) => m.id === place.map) : maps[0];
  const [history, setHistory] = useState(() => ({
    past: [],
    present: {
      scenes: maps.map((m) => m.scene),
      designs: game.theme.studio?.designs || {},
      library: game.theme.studio?.library || { items: [], bindings: {} },
      media: project.media,
    },
    future: [],
  }));
  const { scenes, designs, library, media } = history.present;
  const visuals = useMemo(() => ({ ...designs, ...library.bindings }), [designs, library]);
  const targets = useMemo(() => designTargets(game, maps), [game, maps]);
  const [role, setRole] = useState("");
  const [run, setRun] = useState(newRun);
  const inventory = useMemo(() => previewInventory(game, run), [game, run]);
  const walkMap = useMemo(() => previewMap(map, run.milestones), [map, run.milestones]);

  const scene = scenes.find((s) => s.map === map.id);
  const [walk, setWalk] = useState(false),
    [selected, setSelected] = useState(null),
    [filter, setFilter] = useState("");
  const [modal, setModal] = useState(null),
    [tab, setTab] = useState("design"),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState("");
  const [ai, setAi] = useState({ enabled: false }),
    [instruction, setInstruction] = useState(""),
    [scope, setScope] = useState("room");
  const [left, setLeft] = useState(window.innerWidth > 950),
    [right, setRight] = useState(window.innerWidth > 740);
  const [palette, setPalette] = useState("polar"),
    [preview, setPreview] = useState(null),
    [error, setError] = useState("");
  const [chosenFiles, setChosenFiles] = useState([]),
    [dirty, setDirty] = useState(false);
  const abort = useRef(null),
    dragStart = useRef(null);
  const close = () => {
    setModal(null);
    setError("");
  };
  useEffect(() => {
    fetch("/api/studio/status")
      .then((r) => r.json())
      .then(setAi)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3400);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const prevent = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
  function change(next, looks = designs, models = library, files = media) {
    setHistory((h) => ({
      past: [...h.past.slice(-29), h.present],
      present: { scenes: next, designs: looks, library: models, media: files },
      future: [],
    }));
    setDirty(true);
  }
  function patch(values, files = media) {
    const next = scenes.map((s) => (s.map === map.id ? { ...s, ...values } : s));
    if (
      scene.panorama &&
      !game.files[scene.panorama] &&
      !next.some((s) => s.panorama === scene.panorama)
    ) {
      files = { ...files };
      delete files[scene.panorama];
    }
    change(next, designs, library, files);
  }
  function undo(redo = false) {
    if ((redo && !history.future.length) || (!redo && !history.past.length)) return;
    setHistory(({ past, present, future }) =>
      redo
        ? { past: [...past, present], present: future[0], future: future.slice(1) }
        : { past: past.slice(0, -1), present: past.at(-1), future: [present, ...future] },
    );
    setSelected(null);
    setDirty(true);
  }
  function go(id) {
    setPlace({ map: id, pos: engine.mapInfo(id).spawn });
    setSelected(null);
    setTab("design");
    if (window.innerWidth <= 950) setLeft(false);
  }
  function select(item) {
    if (item && !["prop", "slot"].includes(item.kind))
      item = map.anchors.find((a) => a.kind === item.kind && a.id === item.id);
    setSelected(item || null);
    if (item) {
      setTab("design");
      setRight(true);
      if (window.innerWidth <= 950) setLeft(false);
    }
  }
  function setProp(p, values) {
    const next = values ? { x: p.x, y: p.y, asset: p.asset, turn: p.turn || 0, ...values } : null;
    const props = scene.props.filter((a) => key(a.x, a.y) !== key(p.x, p.y));
    if (next) props.push(next);
    if (props.length > 100) {
      setNotice("This map has reached its 100 prop limit.");
      return;
    }
    patch({ props });
    setSelected(next ? { ...next, kind: "prop" } : null);
  }
  async function load(files) {
    setError("");
    setBusy("Reading and validating maps…");
    try {
      if (files.length > 2 || files.reduce((n, f) => n + f.size, 0) > 520 * 1024 * 1024)
        throw Error("Select up to two ZIPs within the 520 MB limit.");
      const next = files.length
        ? await runWorker({
            action: "load",
            files: await Promise.all(
              files.map(async (file) => new Uint8Array(await file.arrayBuffer())),
            ),
          })
        : demo();
      const compiled = compile(next.game);
      setProject(next);
      setHistory({
        past: [],
        present: {
          scenes: compiled.maps.map((m) => m.scene),
          designs: next.game.theme.studio?.designs || {},
          library: next.game.theme.studio?.library || { items: [], bindings: {} },
          media: next.media,
        },
        future: [],
      });
      setRole("");
      setRun(newRun());
      const id = next.game.theme.world.startMap;
      setPlace({ map: id, pos: compiled.engine.mapInfo(id).spawn });
      setWalk(false);
      setSelected(null);
      setInstruction("");
      setPreview(null);
      setFilter("");
      setChosenFiles([]);
      setDirty(false);
      setTab("design");
      close();
      setNotice("Loaded " + compiled.maps.length + " maps. 3D scenes are ready.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  async function save(legacy) {
    setError("");
    setBusy("Packaging adventure assets…");
    try {
      const bytes = await runWorker({
        action: "save",
        project: { game, media },
        scenes,
        legacy,
        designs,
        library,
      });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download =
        (game.theme.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "adventure") +
        (legacy ? "-classic" : "-studio") +
        ".zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (!legacy) setDirty(false);
      close();
      setNotice("Adventure exported.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  function openGeneration() {
    setScope("room");
    setPalette(scene.palette);
    setModal({ type: "generate" });
  }
  async function generate(useAI) {
    const rooms = scope === "all" ? maps : [map];
    const next = [...scenes];
    const controller = new AbortController();
    abort.current = controller;
    const seed = Date.now() | 0;
    setError("");
    try {
      for (const [i, m] of rooms.entries()) {
        if (controller.signal.aborted) throw Error("Cancelled");
        setBusy((useAI ? "Planning " : "Generating ") + (i + 1) + " / " + rooms.length + " · " + m.name);
        const idx = scenes.findIndex((s) => s.map === m.id);
        if (useAI) {
          const response = await fetch("/api/studio/plan", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(brief(m, scenes[idx], instruction)),
            signal: controller.signal,
          });
          const result = await response.json();
          if (!response.ok) throw Error(result.error || "Could not create the scene.");
          next[idx] = { ...scenes[idx], ...validPlan(result, m.slots) };
        } else next[idx] = { ...scenes[idx], ...generateScene(engine, m.id, palette, seed) };
        if (i % 4 === 0) await new Promise((r) => setTimeout(r, 1));
      }
      if (controller.signal.aborted) throw Error("Cancelled");
      setSelected(null);
      setPreview(next);
      setRight(true);
      close();
    } catch (e) {
      if (controller.signal.aborted) close();
      else setError(e.message);
    } finally {
      abort.current = null;
      setBusy("");
    }
  }
  function step(i) {
    if (modal || busy) return;
    const [dx, dy] = directions[i];
    const door = engine.transitionAt(map.id, place.pos.x + dx, place.pos.y + dy);
    if (door?.lock && !run.unlocked.includes(door.id)) {
      setModal({ type: "lock", door, dx, dy });
      return;
    }
    const next = engine.step(place, dx, dy, run.unlocked, walkMap.challenges);
    setPlace(next);
    if (next.map !== map.id) setNotice(engine.mapName(next.map));
  }
  const near = walk
    ? walkMap.anchors.filter((a) =>
        a.kind === "challenge"
          ? challengeDistance(a, place.pos) <= 2
          : ["artifact", "character"].includes(a.kind) &&
            entityInInteractionRange(a, map.id, place.pos.x, place.pos.y),
      )
    : [];
  function interact() {
    if (modal) return;
    if (!near.length) setNotice("Move closer to an object to interact.");
    else setModal(near.length === 1 ? { type: "interaction", item: near[0] } : { type: "choose", near });
  }
  const selectedKey =
    selected?.kind === "prop"
      ? `prop:${map.id}:${selected.x}:${selected.y}`
      : selected?.kind === "spawn"
        ? "player:" + (role || targets[0]?.id)
        : selected && targetKey(selected);
  const selectedModel = library.bindings[selectedKey] || library.bindings["prop:" + selected?.asset];
  function openLibrary() {
    setModal({ type: "library", initial: selectedKey });
  }
  function openDesigner(item) {
    const initial = item && targetKey(item);
    setModal({ type: "assets", initial: targets.some((t) => t.key === initial) ? initial : undefined });
  }
  const displayedDesigns = useMemo(
    () =>
      walk
        ? Object.fromEntries(
            Object.entries(visuals).filter(
              ([key]) => !key.startsWith("artifact:") || run.visits.has(key.slice("artifact:".length)),
            ),
          )
        : visuals,
    [visuals, walk, run.visits],
  );
  const visibleMaps = maps.filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const displayScene = preview?.find((s) => s.map === map.id) || scene;
  const anchor = selected && !["slot", "prop"].includes(selected.kind);
  const settings = () => {
    setTab("ai");
    setRight(true);
    setSelected(null);
  };
  const progress = busy && (
    <div role="status" className="progress">
      <LoaderCircle className="spin" />
      {busy}
    </div>
  );
  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !walk && !preview && !modal) {
          setChosenFiles([...e.dataTransfer.files]);
          setModal({ type: "load" });
        }
      }}
    >
      <header>
        <div className="brand">
          <span>
            <Boxes />
          </span>
          CTF-RPG <b>Studio</b>
        </div>
        <div className="project">
          <FolderOpen />
          {game.theme.title}
          {dirty && <i title="Unexported changes" />}
        </div>
        <div className="spacer" />
        <button
          className="lib-launch"
          aria-label="Asset library"
          title="Asset library"
          disabled={!!preview}
          onClick={openLibrary}
        >
          <Layers />
          <span>Asset library</span>
        </button>
        <button className="asset-launch" disabled={!!preview} onClick={() => openDesigner(selected)}>
          <Palette />
          Asset designer
        </button>
        <div className="history">
          <button
            className="square"
            title="Undo"
            disabled={!history.past.length || !!preview}
            onClick={() => undo()}
          >
            <Undo2 />
          </button>
          <button
            className="square"
            title="Redo"
            disabled={!history.future.length || !!preview}
            onClick={() => undo(true)}
          >
            <Redo2 />
          </button>
        </div>
        <button
          disabled={!!preview}
          onClick={() => {
            setChosenFiles([]);
            setModal({ type: "load" });
          }}
        >
          <Upload />
          Import
        </button>
        <button disabled={!!preview} className="primary" onClick={() => setModal({ type: "save" })}>
          <Download />
          Export
        </button>
      </header>
      <div className="bar">
        <button
          className="square"
          title="Toggle map browser"
          aria-pressed={left}
          onClick={() => {
            setLeft(!left);
            if (window.innerWidth <= 950) setRight(false);
          }}
        >
          <PanelLeft />
        </button>
        <span>Maps</span>
        <ChevronRight />
        <strong>{map.name}</strong>
        <div className="spacer" />
        <button
          className={"validation " + (issues.length ? "warn" : "")}
          disabled={!!preview}
          onClick={() => setModal({ type: "audit" })}
        >
          {issues.length ? <CircleAlert /> : <CheckCircle2 />}
          {issues.length ? issues.length + " route issues" : "Routes checked"}
        </button>
        <button
          className="square"
          title="Toggle inspector"
          aria-pressed={right}
          onClick={() => {
            setRight(!right);
            if (window.innerWidth <= 950) setLeft(false);
          }}
        >
          <PanelRight />
        </button>
      </div>
      <div className="workspace">
        {left && (
          <aside className="browser">
            <section className="map-list">
              <div className="row">
                <h3>
                  <Layers />
                  World maps
                </h3>
                <span className="count">{maps.length}</span>
              </div>
              <label className="search">
                <Search />
                <input
                  type="search"
                  placeholder="Find a map…"
                  aria-label="Find a map"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
              <div className="scroll">
                {visibleMaps.map((m) => (
                  <button
                    key={m.id}
                    disabled={!!preview && scope !== "all"}
                    aria-pressed={map.id === m.id}
                    className="maprow"
                    onClick={() => go(m.id)}
                  >
                    <Blueprint map={m} scene={(preview || scenes).find((s) => s.map === m.id)} mini />
                    <span>
                      {m.name}
                      <small>
                        {m.challenges.length} challenges · {m.entities.length} NPEs
                      </small>
                    </span>
                    {issues.some((a) => a.map === m.id) ? (
                      <CircleAlert className="warn" />
                    ) : m.id === map.id ? (
                      <ChevronRight />
                    ) : null}
                  </button>
                ))}
                {!visibleMaps.length && <p>No matching maps</p>}
              </div>
            </section>
            <section className="objects">
              <div className="row">
                <h3>
                  <Boxes />
                  Scene objects
                </h3>
                <span className="count">{map.anchors.length}</span>
              </div>
              <div className="scroll">
                {map.anchors.map((a) => {
                  const [, Icon, color] = types[a.kind];
                  return (
                    <button
                      key={a.kind + a.id}
                      className={"obj " + (selected === a ? "highlight" : "")}
                      disabled={!!preview}
                      onClick={() => select(a)}
                    >
                      <Icon style={{ color }} />
                      <span>{a.name}</span>
                      <small>
                        {a.location.x}, {a.location.y}
                      </small>
                    </button>
                  );
                })}
              </div>
            </section>
          </aside>
        )}
        <Stage
          engine={engine}
          map={walk ? walkMap : map}
          scene={displayScene}
          nearby={near}
          inventoryCount={inventory.count}
          unlockedRoutes={run.unlocked}
          allRewards={run.allRewards}
          onInventory={() => {
            if (!busy && !modal) setModal({ type: "inventory" });
          }}
          designs={displayedDesigns}
          playerId={role || targets.find((t) => t.kind === "player")?.id}
          selected={selected}
          onSelect={preview ? () => {} : select}
          media={media}
          walk={walk}
          setWalk={setWalk}
          place={place}
          onStep={step}
          onInteract={interact}
          onNotice={setNotice}
        />
        {right && (
          <aside className="inspector">
            {preview ? (
              <section>
                <h3>
                  <Eye />
                  Review generated scene
                </h3>
                <p>
                  {scope === "all" ? maps.length + " maps" : map.name} · {displayScene.props.length}{" "}
                  props on this map. Gameplay locations are unchanged.
                </p>
                <button
                  className="primary wide"
                  onClick={() => {
                    change(preview);
                    setPreview(null);
                    setTab("design");
                    setNotice("New scenery applied.");
                  }}
                >
                  <Check />
                  Apply changes
                </button>
                <button className="wide" onClick={() => setPreview(null)}>
                  Discard preview
                </button>
              </section>
            ) : (
              <>
                <nav>
                  <button className={tab === "design" ? "active" : ""} onClick={() => setTab("design")}>
                    <SlidersHorizontal />
                    Inspector
                  </button>
                  <button className={tab === "ai" ? "active" : ""} onClick={settings}>
                    <Sparkles />
                    AI designer
                  </button>
                </nav>
                {tab === "design" && !selected && (
                  <>
                    <section>
                      <div className="eyebrow">Environment</div>
                      <h2>{map.name}</h2>
                      <button className="wide" onClick={() => openDesigner()}>
                        <Palette />
                        Design characters &amp; objects
                      </button>
                      <div className="metrics">
                        <span>
                          <Grid2X2 />
                          {map.bounds.right - map.bounds.left + 1} ×{" "}
                          {map.bounds.bottom - map.bounds.top + 1} tiles
                        </span>
                        <span>
                          <Box />
                          {scene.props.length} props
                        </span>
                      </div>
                    </section>
                    <WorldBoundary
                      scene={scene}
                      room={map}
                      media={media}
                      patch={patch}
                      upload={() => setModal({ type: "sky" })}
                    />
                    <section>
                      <h3>Visual style</h3>
                      <div className="swatches">
                        {Object.entries(palettes).map(([id, p]) => (
                          <button
                            key={id}
                            aria-pressed={scene.palette === id}
                            onClick={() => patch({ palette: id })}
                          >
                            <span className={"swatch " + id}>{scene.palette === id && <Check />}</span>
                            {p.name}
                          </button>
                        ))}
                      </div>
                      <div className="row">
                        <h3>
                          <Sun />
                          Brightness
                        </h3>
                        <span className="code">{scene.brightness}%</span>
                      </div>
                      <input
                        aria-label="Brightness"
                        type="range"
                        min="35"
                        max="150"
                        value={scene.brightness}
                        onPointerDown={() => {
                          dragStart.current = history;
                        }}
                        onPointerUp={() => {
                          if (dragStart.current) {
                            const before = dragStart.current;
                            setHistory((cur) => ({
                              ...cur,
                              past: [...before.past.slice(-29), before.present],
                            }));
                            dragStart.current = null;
                          }
                        }}
                        onChange={(e) => patch({ brightness: +e.target.value })}
                      />
                    </section>
                    <section>
                      <div className="row">
                        <h3>Scenery</h3>
                        <button className="subtle" onClick={openGeneration}>
                          <RefreshCw />
                          Generate
                        </button>
                      </div>
                      <p>Choose a prop or an empty obstacle tile in the viewport to customize it.</p>
                      <div className="prop-list">
                        {assets
                          .filter((a) => scene.props.some((p) => p.asset === a))
                          .map((a) => (
                            <button
                              className="obj"
                              key={a}
                              onClick={() =>
                                select({ ...scene.props.find((p) => p.asset === a), kind: "prop" })
                              }
                            >
                              <Box />
                              <span>{a}</span>
                              <small>× {scene.props.filter((p) => p.asset === a).length}</small>
                            </button>
                          ))}
                      </div>
                      {!map.slots.length && (
                        <p>
                          This map has no blocked tiles for props. Its floor, walls and anchors are
                          generated automatically.
                        </p>
                      )}
                    </section>
                    <div className="ai-bottom">
                      <button className="wide" onClick={settings}>
                        <Sparkles />
                        Enhance with AI
                        <ArrowUpRight />
                      </button>
                    </div>
                  </>
                )}
                {tab === "design" && selected && (
                  <section>
                    <button className="subtle back" onClick={() => select(null)}>
                      <ChevronLeft />
                      Environment
                    </button>
                    <div className="eyebrow">{anchor ? types[selected.kind][0] : "Scenery"}</div>
                    <h2>{labelFor(selected)}</h2>
                    <p className="code">
                      Tile {(selected.location || selected).x}, {(selected.location || selected).y}
                    </p>
                    {["challenge", "character", "artifact", "spawn", "prop"].includes(selected.kind) && (
                      <>
                        <button className="wide" onClick={openLibrary} disabled={!!preview}>
                          <Layers />
                          {selectedModel ? "Manage 3D model" : "Assign 3D model"}
                        </button>
                        {selectedModel && (
                          <p>
                            {library.items.find((item) => item.src === selectedModel.src)?.name}
                            {library.bindings[selectedKey]
                              ? " overrides the built-in appearance."
                              : " applies to all " + selected.asset + " props."}
                          </p>
                        )}
                      </>
                    )}
                    {anchor ? (
                      <>
                        <p>
                          <Lock /> Authored placement
                        </p>
                        {["challenge", "artifact", "character", "spawn"].includes(selected.kind) && (
                          <button className="wide primary" onClick={() => openDesigner(selected)}>
                            <Palette />
                            {selected.kind === "spawn" ? "Design player" : "Edit appearance"}
                          </button>
                        )}
                        <p>
                          {selected.text ||
                            selected.nodes?.find((n) => n.id === selected.startNode)?.text ||
                            "This location is linked to the original game map."}
                        </p>
                        {selected.dependsOn?.length > 0 && (
                          <p>Requires {selected.dependsOn.join(", ")}</p>
                        )}
                        {selected.kind === "door" && (
                          <button className="wide" onClick={() => go(selected.to)}>
                            Open destination
                            <ArrowUpRight />
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <h3>Built-in scenery</h3>
                        <div className="asset-grid">
                          {assets.map((a) => (
                            <button
                              key={a}
                              className={selected.asset === a ? "selected" : ""}
                              onClick={() => setProp(selected, { asset: a })}
                            >
                              <Box />
                              {a}
                            </button>
                          ))}
                        </div>
                        {selected.asset && (
                          <>
                            <button
                              className="wide"
                              onClick={() => setProp(selected, { turn: (selected.turn + 1) % 4 })}
                            >
                              <RotateCw />
                              Rotate 90°
                            </button>
                            <button className="wide" onClick={() => setProp(selected, null)}>
                              <Trash2 />
                              Remove prop
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </section>
                )}
                {tab === "ai" && (
                  <section>
                    <h3>
                      <WandSparkles />
                      Describe your changes
                    </h3>
                    <button className="wide" onClick={() => openDesigner()}>
                      <Palette />
                      Design characters &amp; objects
                    </button>
                    <p>
                      Adjust the sky, ceiling, lighting and props. All gameplay locations stay fixed.
                    </p>
                    <textarea
                      rows="6"
                      value={instruction}
                      maxLength={1200}
                      onChange={(e) => setInstruction(e.target.value)}
                      placeholder="Give the lab warm amber lighting and replace barrels with plants…"
                    />
                    <button
                      className="wide primary"
                      disabled={!ai.enabled || !instruction.trim()}
                      onClick={() => {
                        setScope("room");
                        setModal({ type: "ai" });
                      }}
                    >
                      <Sparkles />
                      Preview AI changes
                    </button>
                    <p>
                      {ai.enabled
                        ? "Selected model · " + ai.model
                        : "Choose a provider and model in Model settings to enable AI."}
                    </p>
                    <button className="subtle" onClick={() => setModal({ type: "config" })}>
                      <Settings2 />
                      Model settings
                    </button>
                    <hr />
                    <h3>Offline generator</h3>
                    <p>Build a new arrangement using the local asset library.</p>
                    <button className="wide" onClick={openGeneration}>
                      <RefreshCw />
                      Generate locally
                    </button>
                  </section>
                )}
              </>
            )}
          </aside>
        )}
      </div>
      <footer>
        <span>
          <span className="led" />
          {dirty ? "Unsaved changes" : "Local workspace"}
        </span>
        <span className="controls">
          <Orbit />
          Drag to orbit · Shift + drag to pan · Scroll to zoom
        </span>
        <span>
          <Box />
          {maps.length} scenes · {game.challenges.length} challenges
        </span>
      </footer>
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {modal?.type === "sky" && (
        <Modal title="Upload panorama" onClose={close}>
          <SkyUpload
            close={close}
            save={({ path, data }) => {
              patch({ panorama: path }, { ...media, [path]: data });
              close();
              setNotice("Panorama added. Choose Walk through to see it.");
            }}
          />
        </Modal>
      )}
      {modal?.type === "library" && (
        <Modal title="Asset library" onClose={close}>
          <AssetLibrary
            library={library}
            media={media}
            targets={targets}
            room={map}
            scene={scene}
            initial={modal.initial}
            ai={ai}
            close={close}
            save={(draft, files, key) => {
              if (draft !== library) {
                const kept = new Set(draft.items.map((item) => item.src));
                const next = Object.fromEntries(
                  Object.entries(files).filter(
                    ([path]) => !path.endsWith(".glb") || kept.has(path) || game.files[path],
                  ),
                );
                change(scenes, designs, draft, next);
                if (key.startsWith("player:") && draft.bindings[key]) setRole(key.slice(7));
                setNotice("Library saved. Export the 3D game ZIP to keep your models.");
              }
              close();
            }}
          />
        </Modal>
      )}
      {modal?.type === "assets" && (
        <Modal title="Asset designer" onClose={close}>
          <AssetDesigner
            targets={targets}
            initial={modal.initial}
            designs={designs}
            ai={ai}
            onClose={close}
            onSettings={(initial) => setModal({ type: "config", returnTo: { type: "assets", initial } })}
            onApply={(next, target) => {
              if (target.kind === "player") setRole(target.id);
              if (next !== designs) change(scenes, next);
              close();
              if (next !== designs) setNotice("Designs applied. Export the 3D game ZIP to keep them.");
            }}
          />
        </Modal>
      )}
      {modal?.type === "inventory" && (
        <Modal
          title="Inventory"
          onClose={close}
          onKeyDown={(e) => {
            if (e.key.toLowerCase() === "i" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <Inventory
            items={inventory}
            run={run}
            engine={engine}
            close={close}
            toggleRewards={() => setRun((prev) => ({ ...prev, allRewards: !prev.allRewards }))}
            reset={() => {
              setRun(newRun());
              go(start);
              close();
              setNotice("Preview reset. Back at " + engine.mapName(start) + ".");
            }}
          />
        </Modal>
      )}
      {modal?.type === "interaction" && (
        <Interaction
          item={modal.item}
          previous={run.visits.get(modal.item.id)}
          solve={() => {
            const item = modal.item;
            setRun((prev) => completeChallenge(prev, item));
            const rewards = [...item.rewards.keys.map((k) => k + " key")];
            const n = item.rewards.incantations.length;
            if (n) rewards.push(n + " incantation" + (n === 1 ? "" : "s"));
            setNotice(
              rewards.length
                ? "Simulated solve · " + rewards.join(" · ")
                : "Simulated solve · " + item.name,
            );
            close();
          }}
          close={(node) => {
            const item = modal.item;
            if (item.kind !== "challenge") {
              if (item.kind === "artifact" && !run.visits.has(item.id))
                setNotice("Discovered " + item.name + " · Press I to review");
              setRun((prev) => visitEntity(prev, item, node));
            }
            close();
          }}
        />
      )}
      {modal?.type === "choose" && (
        <Modal title="Choose interaction" onClose={close}>
          {modal.near.map((item) => (
            <button key={item.kind + item.id} onClick={() => setModal({ type: "interaction", item })}>
              {item.name}
              <ChevronRight />
            </button>
          ))}
        </Modal>
      )}
      {modal?.type === "lock" && (
        <Modal title="Locked route" onClose={close}>
          <RouteLock
            door={modal.door}
            destination={engine.mapName(modal.door.to)}
            items={inventory}
            open={(bypass) => {
              const unlocked = [...run.unlocked, modal.door.id];
              const next = engine.step(place, modal.dx, modal.dy, unlocked, walkMap.challenges);
              setRun({ ...run, unlocked });
              setPlace(next);
              setNotice(
                (bypass ? "Preview bypass" : "Route unlocked") + " · " + engine.mapName(next.map),
              );
              close();
            }}
          />
        </Modal>
      )}
      {modal?.type === "load" && (
        <Modal title="Import adventure" onClose={() => !busy && close()}>
          <p>
            Choose a CTF-RPG game ZIP or select a matching theme and content ZIP together. Files stay in
            this browser.
          </p>
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              setChosenFiles([...e.dataTransfer.files]);
            }}
          >
            <FileArchive />
            {chosenFiles.length
              ? chosenFiles.map((f) => f.name).join(" + ")
              : "Drop ZIPs here or browse files"}
            <input
              type="file"
              multiple
              accept=".zip"
              onChange={(e) => setChosenFiles([...e.target.files])}
            />
          </label>
          {dirty && <p className="warn">Opening an adventure replaces your unexported changes.</p>}
          {error && <p role="alert">{error}</p>}
          {progress || (
            <>
              <button
                className="primary"
                disabled={!chosenFiles.length}
                onClick={() => load(chosenFiles)}
              >
                <Upload />
                Import and convert to 3D
              </button>
              <button onClick={() => load([])}>Open sample adventure</button>
            </>
          )}
        </Modal>
      )}
      {modal?.type === "save" && (
        <Modal title="Export adventure" onClose={() => !busy && close()}>
          <div className="summary">
            <span>
              <MapIcon />
              {maps.length} maps
            </span>
            <span>
              <Diamond />
              {game.challenges.length} challenges
            </span>
            <span>
              <UserRound />
              {engine.world.entities.length} NPEs
            </span>
          </div>
          <p>
            Keep the 3D scenes, original game data and bundled assets in an editable ZIP. Import it in
            Studio or a 3D-enabled CTF-RPG server.
          </p>
          <p className="warn">Includes private answers. Share only with trusted organizers.</p>
          {issues.length > 0 && (
            <p className="warn">{issues.length} unresolved route warnings. Review before publishing.</p>
          )}
          {error && <p role="alert">{error}</p>}
          {progress || (
            <>
              <button className="primary" onClick={() => save(false)}>
                <Download />
                Download 3D game ZIP
              </button>
              <button onClick={() => save(true)}>
                <Download />
                Download classic ZIP without 3D
              </button>
            </>
          )}
        </Modal>
      )}
      {modal?.type === "audit" && (
        <Modal title="Route validation" onClose={close}>
          <p>
            Checked {maps.length} maps from the starting room, including walkable ground, interaction
            ranges, locks and prerequisites. This assumes all obtainable rewards and dialogue endings are
            available.
          </p>
          {issues.length ? (
            issues.map((a, i) => (
              <button
                key={i}
                onClick={() => {
                  go(a.map);
                  close();
                }}
              >
                <CircleAlert className="warn" />
                {engine.mapName(a.map)} · {a.message}
              </button>
            ))
          ) : (
            <div className="success">
              <CheckCircle2 />
              All mapped objectives have a route.
            </div>
          )}
        </Modal>
      )}
      {modal?.type === "config" && (
        <Modal title="Model settings" onClose={close}>
          <ModelSettings
            onClose={close}
            onSaved={(next) => {
              setAi(next);
              setModal(modal.returnTo || null);
              setNotice("Model settings saved.");
            }}
          />
        </Modal>
      )}
      {["generate", "ai"].includes(modal?.type) && (
        <Modal
          title={modal.type === "ai" ? "Generate with AI" : "Generate scenery"}
          onClose={() => {
            if (busy) abort.current?.abort();
            else close();
          }}
        >
          <p>
            Replace the current scenery while preserving paths, locks and gameplay objects. Review before
            applying.
          </p>
          {modal.type === "generate" ? (
            <label>
              Visual style
              <select disabled={!!busy} value={palette} onChange={(e) => setPalette(e.target.value)}>
                {Object.entries(palettes).map(([k, p]) => (
                  <option key={k} value={k}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>
              Only your instruction, anonymous layout coordinates, object categories and current props go
              to {ai.model}. Keep secrets out of the prompt.
            </p>
          )}
          <label>
            Apply to
            <select value={scope} disabled={!!busy} onChange={(e) => setScope(e.target.value)}>
              <option value="room">{map.name}</option>
              <option value="all">All {maps.length} maps</option>
            </select>
          </label>
          {modal.type === "ai" && (
            <p>
              Up to {scope === "all" ? maps.length * 2 : 2} model requests with retries. Provider charges
              may apply.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {progress || (
            <button className="primary" onClick={() => generate(modal.type === "ai")}>
              <WandSparkles />
              Generate preview
            </button>
          )}
          {busy && <button onClick={() => abort.current?.abort()}>Cancel generation</button>}
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<Studio />);
