import { mapGrid } from "../../lib/map-grid.mjs";
import React, { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  Backpack,
  Box,
  Map as MapIcon,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  Footprints,
  DoorOpen,
  Diamond,
  UserRound,
  LocateFixed,
  EyeOff,
  Play,
  Square,
  ArrowUp,
  ArrowLeft,
  ArrowDown,
  ArrowRight,
} from "lucide-react";
import { positionTags } from "../../lib/projected-tags";
import { PortalLabels } from "../../lib/portal-labels";
import { CameraCompass } from "../../lib/camera-compass";
import { renderRoom } from "../../lib/scene-renderer.mjs";
import { palettes, key } from "../../lib/studio-scene.mjs";

const WALK_INTERVAL = 178;

export const types = {
  challenge: ["Challenge", Diamond, "#ffbd60"],
  character: ["Character", UserRound, "#c79aff"],
  door: ["Door", DoorOpen, "#69c8ff"],
  artifact: ["Hidden artifact", EyeOff, "#ed97d9"],
  spawn: ["Spawn", LocateFixed, "#52e3c2"],
};
const hex = (n) => "#" + n.toString(16).padStart(6, "0");

export function Blueprint({ map, scene, mini = false, onSelect, selected, image, background }) {
  const { columns, rows } = mapGrid(map);
  const { left, top, right, bottom } = map.bounds;
  const pal = palettes[scene.palette];
  const props = new Map(scene.props.map((p) => [key(p.x, p.y), p]));
  return (
    <svg
      role="img"
      aria-label={map.name + " floor plan"}
      className={mini ? "tiny-map" : "blueprint"}
      viewBox={
        mini
          ? `${left - 0.5} ${top - 0.5} ${right - left + 2} ${bottom - top + 2}`
          : image
            ? `0 0 ${columns} ${rows}`
            : `${left - 1} ${top - 1} ${right - left + 3} ${bottom - top + 3}`
      }
    >
      {image && <image ref={background} width={columns} height={rows} preserveAspectRatio="none" />}
      <path
        fill={hex(pal.floor)}
        opacity={image ? 0.26 : 1}
        d={map.floor.map(({ x, y }) => `M${x} ${y}h.97v.97h-.97Z`).join("")}
      />
      {!mini &&
        map.slots.map((p) => {
          const prop = props.get(key(p.x, p.y));
          return (
            <rect
              key={key(p.x, p.y)}
              x={p.x + 0.06}
              y={p.y + 0.06}
              width=".88"
              height=".88"
              rx=".1"
              fill={prop ? hex(pal.wall) : "#202639"}
              stroke={prop ? hex(pal.accent) : "#65819c"}
              strokeWidth=".05"
              onClick={() => onSelect(prop ? { ...prop, kind: "prop" } : { ...p, kind: "slot" })}
            >
              <title>{prop?.asset || "Add a prop"}</title>
            </rect>
          );
        })}
      {map.anchors.map((a) => (
        <circle
          key={a.kind + a.id}
          cx={a.location.x + 0.5}
          cy={a.location.y + 0.5}
          r={mini ? 0.5 : 0.37}
          fill={types[a.kind][2]}
          stroke="#102037"
          strokeWidth={mini ? 0 : 0.09}
          onClick={() => onSelect?.(a)}
        >
          <title>{a.name}</title>
        </circle>
      ))}
      {selected && (
        <rect
          x={(selected.location || selected).x}
          y={(selected.location || selected).y}
          width="1"
          height="1"
          stroke="white"
          fill="none"
          strokeWidth=".09"
          pointerEvents="none"
        />
      )}
    </svg>
  );
}

export function Stage({
  engine,
  map,
  scene,
  designs,
  playerId,
  selected,
  onSelect,
  media,
  walk,
  setWalk,
  place,
  onStep,
  onInteract,
  onInventory,
  nearby,
  inventoryCount,
  unlockedRoutes,
  allRewards,
  onNotice,
}) {
  const [mode, setMode] = useState("3d"),
    [full, setFull] = useState(false);
  const background = useRef(null);
  const canvas = useRef(null),
    renderer = useRef(null),
    compass = useRef(null),
    steering = useRef(false),
    labels = useRef(null),
    view = useRef(null),
    walkView = useRef(null),
    turn = useRef(0);
  const { pos, travel } = place;
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { onStep, onInteract, onInventory, onNotice, onSelect, pos };
  });
  const [failed, setFailed] = useState(false);
  const is3D = walk || mode === "3d";
  useEffect(() => {
    const data = media[map.background];
    if (is3D || !data || !background.current) return;
    const ext = map.background.split(".").pop().toLowerCase();
    const url = URL.createObjectURL(
      new Blob([data], { type: "image/" + (ext === "jpg" ? "jpeg" : ext) }),
    );
    background.current.setAttribute("href", url);
    return () => URL.revokeObjectURL(url);
  }, [is3D, map, media]);
  useEffect(() => {
    if (!walk) walkView.current = null;
    if (!is3D) return;
    const fail = () => {
      setWalk(false);
      setMode("plan");
      setFailed(true);
      latest.current.onNotice("3D needs WebGL 2. Blueprint editing is still available.");
    };
    let r;
    try {
      r = renderRoom(canvas.current, {
        engine,
        map: map.id,
        scene,
        designs,
        media,
        playerId,
        walk,
        stepInterval: WALK_INTERVAL,
        editing: !walk,
        challenges: map.challenges,
        unlockedRoutes: walk ? unlockedRoutes : [],
        entities: map.entities,
        initialView: walk ? walkView.current : view.current?.id === map.id ? view.current.view : null,
        onSelect: (item) => latest.current.onSelect(item),
        travel: walk ? travel : undefined,
        onPlayerLabels: walk ? (anchors) => positionTags(labels.current, anchors) : undefined,
        autoCamera: compass.current?.auto,
        isSteering: () => steering.current,
        onTurn: (n, yaw) => {
          turn.current = n;
          compass.current?.update(n, yaw);
        },
        onError: fail,
      });
      renderer.current = r;
      if (walk) r.player(latest.current.pos);
    } catch (e) {
      console.error(e);
      fail();
    }
    return () => {
      if (r) {
        if (walk) walkView.current = r.view();
        else view.current = { id: map.id, view: r.view() };
        r.destroy();
      }
      renderer.current = null;
    };
  }, [is3D, engine, map, scene, designs, media, playerId, walk, setWalk, unlockedRoutes, travel]);
  useEffect(() => {
    renderer.current?.select(walk ? null : selected?.location || selected);
  }, [selected, scene, designs, playerId, walk, is3D]);
  useLayoutEffect(() => {
    if (walk) renderer.current?.player(pos);
  }, [pos, walk]);
  const direction = (i) => latest.current.onStep((i - (turn.current % 4) + 4) % 4);
  useEffect(() => {
    // Move focus off the walkthrough toggle so Enter inspects instead of exiting.
    if (walk) canvas.current?.focus({ preventScroll: true });
    const keyDown = (e) => {
      if (document.querySelector("dialog[open]") || /input|textarea|select/i.test(e.target.tagName))
        return;
      if (e.key === "Escape") {
        if (walk) setWalk(false);
        else setFull(false);
        return;
      }
      if (!walk) return;
      const k = e.key.toLowerCase(),
        i = { w: 0, d: 1, s: 2, a: 3, arrowup: 0, arrowright: 1, arrowdown: 2, arrowleft: 3 }[k];
      if (k === "i" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
        e.preventDefault();
        stop();
        if (!e.repeat) latest.current.onInventory();
        return;
      }
      if (e.key === "Enter") {
        if (
          e.defaultPrevented ||
          e.isComposing ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.shiftKey ||
          e.target.closest?.('button,a[href],[contenteditable="true"]')
        )
          return;
        e.preventDefault();
        if (e.repeat) return;
        stop();
        latest.current.onInteract();
        return;
      }
      if (typeof i !== "number") return;
      e.preventDefault();
      if (e.repeat) return;
      if (timer) clearInterval(timer);
      held = k;
      steering.current = true;
      direction(i);
      timer = setInterval(() => {
        if (document.querySelector("dialog[open]")) stop();
        else direction(i);
      }, WALK_INTERVAL);
    };
    let held, timer;
    const stop = () => {
      clearInterval(timer);
      held = null;
      steering.current = false;
    };
    const up = (e) => {
      if (e.key.toLowerCase() === held) stop();
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
    };
  }, [walk, setWalk]);
  const activeControl = (id, label, Icon) => (
    <button
      onClick={() => {
        setFailed(false);
        setMode(id);
      }}
      className={mode === id ? "selected" : ""}
    >
      <Icon />
      {label}
    </button>
  );
  return (
    <main className={"stage " + (full || walk ? "full" : "")}>
      {is3D ? (
        <canvas
          ref={canvas}
          tabIndex={walk ? 0 : undefined}
          aria-label={
            walk
              ? "Walkthrough. Move with WASD or arrow keys and press Enter to inspect or I for inventory."
              : "3D scene. Drag to orbit and scroll to zoom."
          }
        />
      ) : (
        <Blueprint {...{ map, scene, onSelect, selected, background, image: !!media[map.background] }} />
      )}
      {walk && <div className="walk-portals" ref={labels}>
        <PortalLabels engine={engine} map={map.id} travel={travel} unlocked={unlockedRoutes} />
      </div>}
      <div className={walk ? "tools walk-tools" : "tools"}>
        {walk ? (
          <div className="seg">
            <span>
              <Footprints />
              <b>
                {map.name}
                <span className="preview-label"> · Preview</span>
              </b>
            </span>
          </div>
        ) : (
          <div className="seg">
            {activeControl("3d", "3D view", Box)}
            {activeControl("plan", "Blueprint", MapIcon)}
          </div>
        )}
        <div className="toolgroup">
          {walk && (
            <button
              className="bag-button"
              aria-label="Inventory"
              aria-keyshortcuts="i"
              aria-haspopup="dialog"
              title="Inventory (I)"
              onClick={() => {
                canvas.current?.focus({ preventScroll: true });
                onInventory();
              }}
            >
              <Backpack />
              <span>Inventory</span>
              <span className="count">{allRewards ? "All" : inventoryCount}</span>
              <kbd>I</kbd>
            </button>
          )}
          {!walk && (
            <button
              title={full ? "Exit fullscreen" : "Expand viewport"}
              aria-label="Toggle fullscreen preview"
              className="square raised"
              onClick={() => setFull(!full)}
            >
              <Maximize />
            </button>
          )}
          <button
            className={walk ? "primary" : "play"}
            disabled={failed}
            onClick={() => {
              setWalk(!walk);
              onSelect(null);
            }}
          >
            {walk ? <Square fill="currentColor" /> : <Play fill="currentColor" />}
            {walk ? "Exit preview" : "Walk through"}
          </button>
        </div>
      </div>
      {!walk && (
        <div className="legend">
          {Object.entries(types).map(([kind, [label, Icon, color]]) => (
            <span key={kind}>
              <Icon style={{ color }} />
              {label}
            </span>
          ))}
        </div>
      )}
      {is3D && !walk && (
        <div className="zoom seg">
          <button title="Zoom in" onClick={() => renderer.current?.zoom(1.2)}>
            <Plus />
          </button>
          <button title="Zoom out" onClick={() => renderer.current?.zoom(1 / 1.2)}>
            <Minus />
          </button>
          <button title="Reset camera" onClick={() => renderer.current?.reset()}>
            <RotateCcw />
          </button>
          {selected && (
            <button
              title="Focus selection"
              onClick={() => {
                const p = selected.location || selected;
                renderer.current?.focus(p.x, p.y);
              }}
            >
              <LocateFixed />
            </button>
          )}
        </div>
      )}
      {walk && (
        <>
          <CameraCompass
            ref={compass}
            onToggle={(enabled) => {
              renderer.current?.setAutoCamera(enabled);
              canvas.current?.focus({ preventScroll: true });
            }}
          />
          <div className="movement">
            {[ArrowUp, ArrowRight, ArrowDown, ArrowLeft].map((Icon, i) => (
              <button
                className="raised"
                aria-label={["Forward", "Right", "Back", "Left"][i]}
                key={i}
                onClick={() => {
                  canvas.current?.focus({ preventScroll: true });
                  direction(i);
                }}
              >
                <Icon />
              </button>
            ))}
          </div>
          <div className="walkinfo">
            {nearby.length > 0 && (
              <button className="primary" aria-keyshortcuts="Enter" onClick={onInteract}>
                <kbd>Enter</kbd> {nearby.length > 1 ? "Choose interaction" : nearby[0].name}
              </button>
            )}
            <span>WASD to move · Drag to look · Scroll to zoom · Enter to inspect · Esc to exit</span>
          </div>
        </>
      )}
    </main>
  );
}
