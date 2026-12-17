"use client";

import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { ChevronUp, Map as MapIcon, ZoomIn, ZoomOut } from "lucide-react";
import { minimapPose, minimapRoom, minimapView } from "@/lib/minimap.mjs";
import type { createWorld } from "@/lib/world-data.mjs";

const preference = "ctf-rpg.minimap";
export type MinimapHandle = { update: (x: number, y: number, yaw: number) => void };

type Props = {
  ref: Ref<MinimapHandle>;
  engine: ReturnType<typeof createWorld>;
  map: string;
  pos: { x: number; y: number };
  unlockedRoutes: string[];
  focusGame: () => void;
};

export function Minimap({ ref, engine, map, pos, unlockedRoutes, focusGame }: Props) {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(preference) !== "off"; }
    catch { return true; }
  });
  const [zoom, setZoom] = useState(false);
  const grid = useId();
  const terrain = useRef<SVGGElement>(null);
  const arrow = useRef<SVGGElement>(null);
  const pose = useRef({ map, ...pos, yaw: 0 });
  const room = useMemo(() => minimapRoom(engine, map), [engine, map]);
  const view = useMemo(() => minimapView(room, zoom), [room, zoom]);
  const { scale } = view;
  const spacing = scale * (scale < 2 ? 10 : scale < 6 ? 5 : 1);

  // Drive two SVG transforms from the 3D frame, without rerendering the HUD.
  const paint = useCallback((x: number, y: number, yaw: number) => {
    if (!terrain.current || !arrow.current) return;
    const p = minimapPose(view, x, y, yaw);
    terrain.current.setAttribute("transform", `translate(${p.tx} ${p.ty})`);
    arrow.current.setAttribute("transform", `translate(${p.x} ${p.y}) rotate(${p.angle})`);
  }, [view]);
  useImperativeHandle(ref, () => ({
    update(x, y, yaw) {
      const previous = pose.current;
      if (previous.map === map && previous.x === x && previous.y === y && previous.yaw === yaw) return;
      pose.current = { map, x, y, yaw };
      paint(x, y, yaw);
    },
  }), [map, paint]);
  useLayoutEffect(() => {
    if (pose.current.map !== map) pose.current = { map, ...pos, yaw: pose.current.yaw };
    const { x, y, yaw } = pose.current;
    paint(x, y, yaw);
  }, [map, open, pos, paint]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "n" || event.repeat || event.defaultPrevented || event.isComposing ||
          event.altKey || event.metaKey || event.ctrlKey ||
          document.activeElement?.closest("input,textarea,select,[contenteditable=true]") ||
          document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]')) return;
      event.preventDefault();
      setOpen(value => !value);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    try { localStorage.setItem(preference, open ? "on" : "off"); }
    catch { /* Private browsing can block storage. */ }
  }, [open]);

  const toggle = open ? "Hide minimap" : "Show minimap";
  const zoomLabel = zoom ? "Show whole room" : "Zoom in and follow player";
  const Zoom = zoom ? ZoomOut : ZoomIn;
  return <div role="group" className="room-minimap" data-open={open} aria-label="Navigation">
    <div className="minimap-tools">
      {open && room.canZoom && <button type="button" aria-label={zoomLabel} title={zoomLabel}
        onClick={() => { setZoom(!zoom); focusGame(); }}><Zoom size={17} /></button>}
      <button className="minimap-toggle" type="button" aria-label={toggle} aria-expanded={open}
        aria-keyshortcuts="N" title={`${toggle} (N)`}
        onClick={() => { setOpen(!open); focusGame(); }}>
        <MapIcon size={17} />
        {open && <><span>Minimap</span><ChevronUp size={16} /></>}
      </button>
    </div>
    {open && <svg className="minimap-chart" viewBox="0 0 200 140" role="img"
      aria-label={`North up. You are at ${pos.x}, ${pos.y}. Arrow shows camera direction. Ring marks spawn. Mint doors are open, gold doors are locked.`}>
      <defs>
        <pattern id={grid} width={spacing} height={spacing} patternUnits="userSpaceOnUse"
          x={-scale / 2} y={-scale / 2}>
          <path d={`M0 ${spacing}V0H${spacing}`} stroke="#b8f8ff" strokeOpacity=".18" fill="none" />
        </pattern>
      </defs>
      <g ref={terrain}>
        <path d={room.floor} transform={`scale(${scale})`} fill="#417183" />
        <rect x={(room.left - 0.5) * scale} y={(room.top - 0.5) * scale}
          width={room.width * scale} height={room.height * scale} fill={`url(#${grid})`} />
        <circle cx={room.spawn.x * scale} cy={room.spawn.y * scale} r="4" fill="#192d44" stroke="#dacbff" strokeWidth="2" />
        {room.doors.map(door => <rect key={door.id} x={door.x * scale - 4} y={door.y * scale - 4}
          width="8" height="8" rx="1.5" stroke="#0d2835" strokeWidth="1.5"
          fill={door.locked && !unlockedRoutes.includes(door.id) ? "#ffbf55" : "#89ffdb"} />)}
      </g>
      <g ref={arrow} className="minimap-arrow">
        <path d="M0 0L-17 -25Q0 -35 17 -25Z" fill="#dcfff5" opacity=".21" />
        <path d="M0 -10L7.5 7L0 4L-7.5 7Z" fill="#fff" stroke="#092531" strokeWidth="2" strokeLinejoin="round" />
      </g>
    </svg>}
  </div>;
}
