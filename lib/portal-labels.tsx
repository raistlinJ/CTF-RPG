import React, { useMemo } from "react";
import { CornerUpLeft, DoorOpen, LockKeyhole } from "lucide-react";
import { roomPortals } from "./room-portals.mjs";
import type { createWorld } from "./world-data.mjs";
import "./portal-labels.css";

export function PortalLabels({ engine, map, travel, unlocked }: {
  engine: ReturnType<typeof createWorld>;
  map: string;
  travel?: { from: string; to: string }[];
  unlocked: string[];
}) {
  const routes = useMemo(() => roomPortals(engine, map, travel), [engine, map, travel]);
  return routes.map(route => {
    const locked = route.lock && !unlocked.includes(route.id);
    const Icon = locked ? LockKeyhole : route.returning ? CornerUpLeft : DoorOpen;
    const state = locked ? "locked" : route.returning ? "return" : "open";
    const name = engine.mapName(route.to);
    return <div key={route.id} data-anchor={`portal:${route.id}`} data-route={state}
      className="player-tag portal-label" role="img"
      aria-label={`${locked ? "Locked portal to" : route.returning ? "Return to" : "Portal to"} ${name}`}>
      <Icon size={15} aria-hidden="true" /><span>{name}</span>
    </div>;
  });
}
