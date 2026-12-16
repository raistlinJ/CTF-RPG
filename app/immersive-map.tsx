"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { CameraCompass, type CompassHandle } from "@/lib/camera-compass";
import { createWorld, activeWorld } from "@/lib/world-data.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { EntitySummary } from "@/lib/non-player-entities";

export type ScenePlan = {
  map: string;
  palette: string;
  boundary?: "indoor" | "day" | "sunset" | "night";
  panorama?: string;
  brightness: number;
  props: { asset: string; x: number; y: number; turn: number }[];
};
type Props = {
  scene: ScenePlan;
  designs: Record<string, unknown>;
  playerId: string;
  pos: { x: number; y: number };
  players: NearbyPlayer[];
  crowned: boolean;
  challenges: {
    id: string;
    map: string;
    location: { x: number; y: number };
    icon?: string;
    iconSize?: number;
  }[];
  entities: EntitySummary[];
  solved: string[];
  onTurn: (turn: number) => void;
  onMove: (dx: number, dy: number) => void;
  onPlayer: (p: NearbyPlayer) => void;
  onError: () => void;
};

// Keep the renderer outside the classic bundle. Networking and gameplay actions
// stay in Game, so switching views cannot change a player's progress.
export default function ImmersiveMap(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  const compass = useRef<CompassHandle>(null);
  type Runtime = ReturnType<typeof import("@/lib/scene-renderer.mjs").renderRoom>;
  const runtime = useRef<Runtime | null>(null);
  const lastView = useRef<ReturnType<Runtime["view"]> | null>(null);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const { scene, pos, players, crowned } = props;
  // Enter searches the map after switching views instead of reactivating the toggle.
  useEffect(() => {
    canvas.current?.focus({ preventScroll: true });
  }, []);
  const layout = JSON.stringify({
    designs: props.designs,
    playerId: props.playerId,
    challenges: props.challenges
      .filter((c) => c.map === scene.map)
      .map(({ id, map, location, icon, iconSize }) => ({
        id,
        map,
        location,
        icon,
        iconSize,
        solved: props.solved.includes(id),
      })),
    entities: props.entities.filter((e) => e.map === scene.map),
  });
  useEffect(() => {
    let live = true;
    if (!lastView.current) latest.current.onTurn(0);
    void import("@/lib/scene-renderer.mjs")
      .then(({ renderRoom }) => {
        if (!live || !canvas.current) return;
        const renderer = renderRoom(canvas.current, {
          ...JSON.parse(layout),
          engine: createWorld(activeWorld),
          map: scene.map,
          scene,
          walk: true,
          initialView: lastView.current,
          snapEnabled: compass.current?.enabled,
          onTurn: (turn: number, yaw: number) => {
            latest.current.onTurn(turn);
            compass.current?.update(turn, yaw);
          },
          onPlayer: (name: string) => {
            const player = latest.current.players.find((p) => p.username === name);
            if (player) latest.current.onPlayer(player);
          },
          onError: () => latest.current.onError(),
        });
        runtime.current = renderer;
        renderer.player(latest.current.pos, latest.current.players, latest.current.crowned);
      })
      .catch(() => {
        if (live) latest.current.onError();
      });
    return () => {
      live = false;
      if (runtime.current) lastView.current = runtime.current.view();
      runtime.current?.destroy();
      runtime.current = null;
    };
  }, [scene, layout]);
  useLayoutEffect(() => {
    runtime.current?.player(pos, players, crowned);
  }, [pos, players, crowned]);
  return (
    <div className="world immersive-map">
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="3D exploration. Drag to look, scroll to zoom, move with WASD and press Enter to search."
      />
      <CameraCompass
        ref={compass}
        onToggle={(enabled) => {
          runtime.current?.setSnap(enabled);
          canvas.current?.focus({ preventScroll: true });
        }}
      />
      <div className="immersive-keys">
        {[
          [0, -1, "↑"],
          [-1, 0, "←"],
          [0, 1, "↓"],
          [1, 0, "→"],
        ].map(([x, y, label]) => (
          <button
            key={label}
            type="button"
            aria-label={`Move ${label}`}
            onClick={() => {
              canvas.current?.focus({ preventScroll: true });
              props.onMove(+x, +y);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <span className="immersive-label">
        Drag to look · Scroll to zoom · {pos.x}, {pos.y}
      </span>
    </div>
  );
}
