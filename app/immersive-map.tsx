"use client";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { LockKeyhole, MessageCircle, Search } from "lucide-react";
import { CameraCompass, type CompassHandle } from "@/lib/camera-compass";
import { createWorld, activeWorld } from "@/lib/world-data.mjs";
import { PortalLabels } from "@/lib/portal-labels";
import { Minimap, type MinimapHandle } from "./minimap";
import { MovementJoystick } from "./movement-joystick";
import { PlayerLabels, positionPlayerLabels } from "./player-labels";
import type { ChatDelivery, NearbyPlayer } from "./use-player-presence";
import { TeamEmojiNotices, type TeamEmojiEvent } from "./team-emoji-effects";
import type { EmojiComboEffect } from "./emoji-combo-effects";
import type { useFreeMovement } from "./use-free-movement";
import type { ActiveEntityReaction } from "./entity-emoji-effects";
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
  travel?: { from: string; to: string }[];
  designs: Record<string, unknown>;
  playerId: string;
  dance?: NearbyPlayer["emote"];
  self?: NearbyPlayer;
  teamEmojis: TeamEmojiEvent[];
  chatLinks?: ChatDelivery[];
  emojiCombos: EmojiComboEffect[];
  onSelf: () => void;
  pos: { x: number; y: number };
  players: NearbyPlayer[];
  challenges: {
    id: string;
    map: string;
    location: { x: number; y: number };
    icon?: string;
    iconSize?: number;
  }[];
  entities: EntitySummary[];
  entityReaction: ActiveEntityReaction | null;
  solved: string[];
  unlockedRoutes: string[];
  prompts: { key: string; label: string; kind: string }[];
  onInteract: (key: string) => void;
  movement: ReturnType<typeof useFreeMovement>;
  onPlayer: (p: NearbyPlayer) => void;
  onError: () => void;
};

// Keep the renderer outside the classic bundle. Networking and gameplay actions
// stay in Game, so switching views cannot change a player's progress.
export default function ImmersiveMap(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const minimap = useRef<MinimapHandle>(null);
  const world = activeWorld;
  const engine = useMemo(() => createWorld(world), [world]);
  const compass = useRef<CompassHandle>(null);
  type Runtime = ReturnType<typeof import("@/lib/scene-renderer.mjs").renderRoom>;
  const runtime = useRef<Runtime | null>(null);
  const lastView = useRef<ReturnType<Runtime["view"]> | null>(null);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const { scene, pos, players, dance } = props;
  // Enter searches the map after switching views instead of reactivating the toggle.
  useEffect(() => {
    canvas.current?.focus({ preventScroll: true });
  }, []);
  const layout = JSON.stringify({
    travel: props.travel,
    designs: props.designs,
    unlockedRoutes: props.unlockedRoutes,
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
    const resize = new ResizeObserver(() => runtime.current?.refreshLabels());
    const chart = canvas.current?.parentElement?.querySelector(".room-minimap");
    if (chart) resize.observe(chart);
    void import("@/lib/scene-renderer.mjs")
      .then(({ renderRoom }) => {
        if (!live || !canvas.current) return;
        const renderer = renderRoom(canvas.current, {
          ...JSON.parse(layout),
          engine,
          map: scene.map,
          scene,
          walk: true,
          initialView: lastView.current,
          autoCamera: compass.current?.auto,
          freeMove: (...args: Parameters<Props["movement"]["frame"]>) => latest.current.movement.frame(...args),
          onNavigate: (x: number, y: number, yaw: number) => minimap.current?.update(x, y, yaw),
          onTurn: (turn: number, yaw: number) => {
            compass.current?.update(turn, yaw);
          },
          onPlayerLabels: (anchors: Parameters<typeof positionPlayerLabels>[1]) => positionPlayerLabels(labels.current, anchors),
          onInteract: (key: string) => latest.current.onInteract(key),
          onSelf: () => latest.current.onSelf(),
          onPlayer: (name: string) => {
            const player = latest.current.players.find((p) => p.username === name);
            if (player) latest.current.onPlayer(player);
          },
          onError: () => latest.current.onError(),
        });
        runtime.current = renderer;
        renderer.interactions(latest.current.prompts);
        renderer.player(latest.current.pos, latest.current.players, latest.current.dance, latest.current.entityReaction?.entity.id);
      })
      .catch(() => {
        if (live) latest.current.onError();
      });
    return () => {
      live = false;
      resize.disconnect();
      if (runtime.current) lastView.current = runtime.current.view();
      runtime.current?.destroy();
      runtime.current = null;
    };
  }, [scene, layout, engine]);
  useLayoutEffect(() => {
    runtime.current?.interactions(props.prompts);
  }, [props.prompts]);
  useLayoutEffect(() => {
    runtime.current?.player(pos, players, dance, props.entityReaction?.entity.id);
  }, [pos, players, dance, props.entityReaction, props.self?.emote, props.self?.speech, props.self?.typingAt, props.teamEmojis, props.chatLinks]);
  return (
    <div className="world immersive-map">
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="3D exploration. Drag to look, scroll to zoom, move with WASD, hold Shift to run, press R to react, T to chat, N to toggle the minimap and Enter to interact or search. Click or tap a highlighted object or character to interact."
      />
      <PlayerLabels ref={labels} players={players} self={props.self} events={props.teamEmojis} links={props.chatLinks}
        entityReaction={props.entityReaction} onPlayer={props.onPlayer}>
        <PortalLabels engine={engine} map={scene.map} travel={props.travel} unlocked={props.unlockedRoutes} />
        {props.prompts.map(prompt => {
          const Icon = prompt.kind === "door" ? LockKeyhole : prompt.key.startsWith("character:") ? MessageCircle : Search;
          return <div className="player-tag" key={prompt.key} data-anchor={`interaction:${prompt.key}`}>
            <button type="button" className="interaction-prompt" title={prompt.label} aria-haspopup="dialog"
              onClick={() => props.onInteract(prompt.key)}>
              <Icon size={16} aria-hidden="true" /><span>{prompt.label}</span>
            </button>
          </div>;
        })}
      </PlayerLabels>
      <TeamEmojiNotices events={props.teamEmojis} combos={props.emojiCombos} />
      <CameraCompass
        ref={compass}
        onToggle={(enabled) => {
          runtime.current?.setAutoCamera(enabled);
          canvas.current?.focus({ preventScroll: true });
        }}
      />
      <Minimap ref={minimap} engine={engine} map={scene.map} pos={pos} unlockedRoutes={props.unlockedRoutes}
        focusGame={() => canvas.current?.focus({ preventScroll: true })} />
      <MovementJoystick input={props.movement.input} />
      <span className="immersive-label">
        WASD to move · Shift to run · Drag to look · Scroll to zoom · B to dance
      </span>
    </div>
  );
}
