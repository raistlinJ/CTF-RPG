"use client";
import { BASE_COLUMNS, tileX, tileY, gridStyle, mapGrid, mapView, gridViewBox } from "@/lib/map-grid.mjs";
import { drawBossIcon, challengeSize, challengeTiles, challengeBounds, drawChallengeFootprint } from "@/lib/challenge-icon.mjs";
import { startPolling } from "@/lib/adaptive-poll.mjs";
import { useBossSprites } from "./use-boss-sprites";
import { useExplorerMotion } from "./use-explorer-motion";
import { usePlayerReplay } from "./use-player-replay";
import { useFreeMovement } from "./use-free-movement";
import { useHeldMovement } from "./use-held-movement";
// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import TeamPanel from "./team-panel";
import { ExpeditionNotice, ExpeditionPanel, FullscreenToggle, ReactionPicker } from "./immersive-hud";
import { NearbyChat, type ChatHandle } from "./nearby-chat";
import ImmersiveMap, { type ScenePlan } from "./immersive-map";
import { useConversationInbox } from "./use-conversation-inbox";
import AdminWarp from "./admin-warp";
import { usePersonalMutes, PersonalMuteButton, PersonalMuteControls, type PersonalMutes } from "./personal-mutes";
import ChallengeCutscene, { type Cutscene } from "./challenge-cutscene";
import { EntityConversation, EntityMarker } from "./entity-dialogue";
import SolvedAnswer from "./solved-answer";
import { ChallengeBriefing, ChallengeHints } from "./challenge-materials";
import { drawCharacter, matchingSprite, MAP_AVATAR_SIZE, type SpriteImage } from "@/lib/character-artwork";
import { administratorAppearance } from "@/lib/administrator-appearance.mjs";
import type { EntitySummary } from "@/lib/non-player-entities";
import { nearbyInteractions } from "@/lib/nearby-interactions.mjs";
import { entityInInteractionRange } from "@/lib/non-player-entities.mjs";
import { clientUuid } from "@/lib/client-uuid.mjs";
import { savedMessageReadAt, saveMessageReadAt } from "@/lib/message-inbox.mjs";
import { KEY_PALETTE, hintCostLabel } from "@/lib/inventory-data.mjs";
import { PlayerInventory, TransportUnlock, type Inventory, type LockedTransport } from "./player-inventory";
import { usePlayerPresence, type NearbyPlayer, type SolveShine } from "./use-player-presence";
import { PlayerEmotePicker, PlayerEmoteBubble } from "./player-emotes";
import { DANCE_EMOTE, SAD_EMOTE, isAvatarAction, isDanceEmote, victoryDance } from "@/lib/player-emotes.mjs";
import TeamEmojiPicker from "./team-emoji-picker";
import { TeamEmojiLinks, TeamEmojiNotices, type TeamEmojiEvent, type SentTeamEmoji } from "./team-emoji-effects";
import EmojiComboEffects, { type EmojiComboEffect } from "./emoji-combo-effects";
import SolveCelebrationEffects, { MapSolveCelebration } from "./solve-celebration-effects";
import EntityEmojiEffects, { type ActiveEntityReaction } from "./entity-emoji-effects";
import { useSolveCelebrations, type CelebrationProgress, type SolveCelebration } from "./use-solve-celebrations";
import TeamSetup, { type Team } from "./team-setup";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ScoresPanel from "./scoreboard/scores-panel";
import TeamPointGifts from "./team-point-gifts";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import NotificationsInbox from "./notifications-inbox";
import { MidiPlayer, type MusicConfig } from "@/lib/midi-player";
import { soundVolume } from "@/lib/sound-volume.mjs";
import {
  Crown,
  Users,
  Settings,
  Backpack,
  Compass,
  Cpu,
  Snowflake,
  Trophy,
  Volume2,
  VolumeX,
  LogOut,
  Sparkles,
  MapPin,
  MessageCircle,
  Music2,
  Flag,
} from "lucide-react";
import {
  buildings,
  step,
  mapName,
  mapInfo,
  activeWorld,
  configureWorld,
  canPlaceChallenge,
  transportTiles,
  portalTiles,
  transitionAt,
} from "@/lib/world-data.mjs";

type Place = {
  map: string;
  pos: { x: number; y: number };
  travel?: { from: string; to: string; transportId?: string }[];
};
type Hero = string;
type User = {
  username: string;
  hero: Hero;
  role?: "admin" | "student";
  spawn: { map: string; location: { x: number; y: number } };
};
type Character = {
  id: string;
  name: string;
  subtitle: string;
  sprite: string | null;
  fallback: "web" | "thunder" | "shield";
  administrator?: boolean;
};
type GameConfig = {
  characters: Character[];
  audio: MusicConfig;
  allowRegistration: boolean;
  theme: {
    studio?: { scenes: ScenePlan[] };
    title: string;
    badge: "snowflake" | "cpu" | "compass";
    description: string;
    characters: Character[];
    bossSprites: Record<string, string>;
    adminSprite: string | null;
    world: Omit<typeof activeWorld, "maps"> & { maps: ((typeof activeWorld.maps)[number] & { music?: string | null })[]; entities?: EntitySummary[] };
    sounds?: { maps: Record<string, string | null>; events: Record<string, string | null>; volumes?: { music: Record<string, number>; maps: Record<string, number>; events: Record<string, number> } };
  };
  themeRevision: number;
  scoreboard: { visibility: "admins" | "all"; mode: string };
};
type Challenge = {
  solveCount?: number;
  id: string;
  map: string;
  object: string;
  icon?: "star" | "boss";
  bossStyle?: string;
  iconSize?: 1 | 2 | 3;
  location: { x: number; y: number };
  region: string;
  text: string;
  points: number;
  grading: "automatic" | "manual";
  submission: {
    answer: string;
    revision: number;
    status: "pending" | "graded";
    feedback: string;
    grade: number | null;
    submittedAt: number;
    gradedAt: number | null;
  } | null;
  answerRules?: string | null;
  caseSensitive: boolean;
  remainingPoints: number;
  awardedPoints: number | null;
  solvedByYou?: boolean | null;
  hintCost: number;
  hintsLocked?: boolean;
  hints: {
    id: string;
    label: string;
    cost: number;
    rewardCost: { keys: string[]; incantationCount: number };
    available: boolean;
    affordable?: boolean;
    unlocked: boolean;
    text?: string;
  }[];
  downloads: { name: string; url: string; filename?: string }[];
  discoveryVideo?: string | null;
  solveVideo?: string | null;
  discoveryCutsceneSeen?: boolean;
  solveCutsceneSeen?: boolean;
  rewards?: { keys: string[]; incantationCount: number };
};
type GameState = {
  designs?: Record<string, unknown>;
  archivedChallenges?: Challenge[];
  entities?: EntitySummary[];
  challenges: Challenge[];
  solved: string[];
  score: number;
  discovered: string[];
  inventory: Inventory;
  unlockedTransports: string[];
  expeditionComplete: boolean;
  celebrationProgress?: CelebrationProgress;
};
type GameResponse = GameState & {
  error?: string;
  correct?: boolean;
  submitted?: boolean;
  awardedPoints?: number;
};
function useSprite(path: string | null) {
  const [artwork, setArtwork] = useState<SpriteImage | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live) setArtwork({ path, image: img });
    };
    img.onerror = () => {
      if (live) setArtwork({ path, image: null });
    };
    img.src = path;
    return () => {
      live = false;
    };
  }, [path]);
  return matchingSprite(path, artwork);
}
// Keep animation frames confined to player markers and their attached effects.
function PlayerMapLayer({ map, players: reportedPlayers, challenges, pos, selfPlayer, selfMarkers, characters, adminSprite, messageCount, onOpenMessages, onPlayerSelect, teamEmojis, emojiCombos }: {
  map: string;
  players: NearbyPlayer[];
  challenges: Challenge[];
  pos: { x: number; y: number };
  selfPlayer: NearbyPlayer;
  selfMarkers: { teammate: boolean; crowned: boolean };
  characters: Character[];
  adminSprite: string | null;
  messageCount: number;
  onOpenMessages?: () => void;
  onPlayerSelect?: (x: number, y: number) => void;
  teamEmojis: TeamEmojiEvent[];
  emojiCombos: EmojiComboEffect[];
}) {
  const players = usePlayerReplay(map, reportedPlayers, challenges);
  return <>
    <div className="nearby-player-layer" aria-label="Players on this map">
      {messageCount > 0 && onOpenMessages && (
        <button
          type="button"
          className="avatar-message-badge"
          aria-label={`Open messages: ${messageCount} unread`}
          aria-haspopup="dialog"
          title="Open your inbox. Use Messages in the header to reopen it anytime."
          onClick={onOpenMessages}
          style={{
            left: "var(--explorer-x)",
            top: "var(--explorer-y)",
          }}
        >
          <MessageCircle size={14} aria-hidden="true" /> {messageCount} · Open
        </button>
      )}
      {players.some((p) => p.x === pos.x && p.y === pos.y) &&
        (selfMarkers.teammate || selfMarkers.crowned) && (
          <div
            className="self-player-markers"
            style={{
              left: "var(--explorer-x)",
              top: "var(--explorer-y)",
            }}
            aria-label="Your explorer markers"
          >
            {selfMarkers.teammate && (
              <i className="team-halo" aria-hidden="true" />
            )}
            {selfMarkers.crowned && (
              <Crown className="team-crown" aria-hidden="true" />
            )}
          </div>
        )}

      {Array.from(
        new Map(
          [...players, selfPlayer].map((p) => [
            `${p.x},${p.y}`,
            { x: p.x, y: p.y },
          ]),
        ).values(),
      ).map((tile) => {
        const occupants = [...players, selfPlayer].filter(
          (p) => p.x === tile.x && p.y === tile.y,
        );
        const p =
          occupants.find((p) => p.username !== selfPlayer.username) ||
          selfPlayer;
        const own = p.username === selfPlayer.username;
        const character =
          p.role === "admin"
            ? administratorAppearance(adminSprite)
            : characters.find((c) => c.id === p.hero);
        return (
          <button
            type="button"
            key={p.username}
            className={
              "nearby-player " +
              (p.teammate ? "teammate " : "") +
              (p.crowned ? "crowned" : "")
            }
            style={{
              left: own ? "var(--explorer-x)" : tileX(tile.x + 0.5),
              top: own ? "var(--explorer-y)" : tileY(tile.y + 0.5),
            }}
            aria-label={`${own ? "Show emoji reactions and view player" : "View players"}: ${occupants.map((p) => p.username).join(", ")}`}
            aria-haspopup="dialog"
            onClick={() => {
              const reported = own ? selfPlayer : reportedPlayers.find(player => player.username === p.username);
              if (reported) onPlayerSelect?.(reported.x, reported.y);
            }}
          >
            {p.teammate && <i className="team-halo" aria-hidden="true" />}
            {!own && character && <Portrait hero={character} />}
            {p.crowned && (
              <Crown className="team-crown" aria-hidden="true" />
            )}
            {!own && <span>{p.username}</span>}
            {occupants.length > 1 && (
              <b className="player-count">{occupants.length}</b>
            )}
          </button>
        );
      })}
    </div>
    {[...players, selfPlayer].filter(player => player.emote).map(player => (
      <PlayerEmoteBubble key={`${player.username}:${player.emote!.expiresAt}`} username={player.username} emote={player.emote!}
        style={{
          left: player.username === selfPlayer.username ? "var(--explorer-x)" : tileX(player.x + 0.5),
          top: player.username === selfPlayer.username ? "var(--explorer-y)" : tileY(player.y + 0.5),
        }} />
    ))}
    <TeamEmojiLinks viewBox={gridViewBox(mapGrid(mapInfo(map)))} events={teamEmojis} players={players} self={selfPlayer} />
    <EmojiComboEffects combos={emojiCombos} players={players} self={selfPlayer} />

  </>;
}

export function World({
  hero,
  map,
  pos,
  challenges,
  solved,
  onMove,
  onSelect,
  selectionAllowed,
  selectionLabel,
  selectedChallengeId,
  onChallengeDrop,
  entities = [],
  players = [],
  characters = [],
  bossSpritePaths = {},
  adminSprite = null,
  onPlayerSelect,
  selfPlayer,
  messageCount = 0,
  onOpenMessages,
  solveShines = [],
  teamEmojis = [],
  emojiCombos = [],
  solveCelebration = null,
  entityReaction = null,
  selfMarkers = { teammate: false, crowned: false },
  unlockedTransports = [],
}: {
  hero: Character;
  map: string;
  pos: { x: number; y: number };
  challenges: Challenge[];
  solved: string[];
  onMove: (x: number, y: number) => void;
  onSelect?: (x: number, y: number) => void;
  selectionAllowed?: (map: string, x: number, y: number) => boolean;
  selectionLabel?: string;
  selectedChallengeId?: string;
  onChallengeDrop?: (id: string, x: number, y: number) => void;
  entities?: EntitySummary[];
  players?: NearbyPlayer[];
  characters?: Character[];
  bossSpritePaths?: Record<string, string>;
  adminSprite?: string | null;
  onPlayerSelect?: (x: number, y: number) => void;
  selfPlayer?: NearbyPlayer;
  messageCount?: number;
  onOpenMessages?: () => void;
  solveShines?: SolveShine[];
  teamEmojis?: TeamEmojiEvent[];
  emojiCombos?: EmojiComboEffect[];
  solveCelebration?: SolveCelebration | null;
  entityReaction?: ActiveEntityReaction | null;
  selfMarkers?: { teammate: boolean; crowned: boolean };
  unlockedTransports?: string[];
}) {
  const [selectedSolvedId, setSelectedSolvedId] = useState<string | null>(null);
  const selectedSolved = challenges.find(q => q.id === selectedSolvedId && q.map === map && solved.includes(q.id));
  const ref = useRef<HTMLCanvasElement>(null);
  const explorerRef = useRef<HTMLCanvasElement>(null);
  const room = mapInfo(map);
  const [overview, setOverview] = useState(false);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const query = window.matchMedia("(max-width: 650px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const editor = !!onSelect;
  const view = useMemo(() => mapView(editor ? { ...room, bounds: null } : room, editor || overview, narrow),
    [room, editor, overview, narrow]);
  const { columns, rows } = view;
  const surfaceRef = useExplorerMotion(map, pos, !!onSelect, view);
  const drag = useRef<{ id: string; pointerId: number; startX: number; startY: number; offsetX: number; offsetY: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  function tileAt(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
    const r = canvas.getBoundingClientRect();
    return { x: Math.floor((clientX - r.left) / r.width * columns), y: Math.floor((clientY - r.top) / r.height * rows) };
  }
  function cancelDrag() {
    if (drag.current?.active) suppressClick.current = true;
    drag.current = null;
    setDragPreview(null);
  }
  const image = useSprite(hero.sprite);
  const bossSprites = useBossSprites(bossSpritePaths);
  const background = useSprite(room?.background || null);
  // Saved painted terrain replaces the legacy obstacle rectangles. Build the
  // floor once per room, combining neighboring tiles into horizontal spans.
  const paintedFloor = useMemo(() => {
    if (!room || room.background || !("ground" in room) || !Array.isArray(room.ground)) return null;
    const path = new Path2D();
    const cells = new Set(room.ground.map(([x, y]) => y * columns + x));
    const { left, right, top, bottom } = room.bounds;
    for (let y = top; y <= bottom; y++) {
      let start = left;
      for (let x = left; x <= right + 1; x++) {
        if (x <= right && cells.has(y * columns + x)) continue;
        if (start < x) path.rect(start * 24, y * 24, (x - start) * 24, 24);
        start = x + 1;
      }
    }
    return path;
  }, [room, columns]);
  useLayoutEffect(() => {
    const ctx = explorerRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 960, 672);
    drawCharacter(ctx, 480, 336, hero, image, MAP_AVATAR_SIZE);
    ctx.fillStyle = "#264954";
    ctx.fillRect(477, 358, 6, 3);
  }, [hero, image, onSelect]);
  // Clear and redraw before paint so a changed appearance cannot flash the old frame.
  useLayoutEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const t = 24;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);
    const info = mapInfo(map);
    ctx.fillStyle = info?.wall || "#1b2e39";
    ctx.fillRect(0, 0, c.width, c.height);
    if (info) {
      const b = info.bounds;
      ctx.fillStyle = info.floor;
      if (paintedFloor) ctx.fill(paintedFloor);
      else ctx.fillRect(
        b.left * t,
        b.top * t,
        (b.right - b.left + 1) * t,
        (b.bottom - b.top + 1) * t,
      );
    }
    if (background) ctx.drawImage(background, 0, 0, c.width, c.height);
    else if (info) {
      ctx.fillStyle = info.wall;
      if (!paintedFloor) for (const b of info.obstacles)
        ctx.fillRect(b.x * t, b.y * t, b.w * t, b.h * t);
      if (map === activeWorld.startMap)
        for (const b of buildings) {
          ctx.fillStyle = b.color;
          ctx.fillRect(b.x * t, b.y * t, b.w * t, b.h * t);
          ctx.fillStyle = "#d5b86d";
          ctx.fillRect(b.door.x * t, b.door.y * t, t, t);
        }
      if (!onSelect && columns > BASE_COLUMNS) {
        // Sparse grid lines give movement a visible reference on open terrain.
        ctx.fillStyle = "rgba(94,136,145,0.14)";
        for (let x = 0; x < columns; x++) ctx.fillRect(x * t, 0, 1, c.height);
        for (let y = 0; y < rows; y++) ctx.fillRect(0, y * t, c.width, 1);
      }
      const exit = info.exit;
      if (exit) {
        ctx.fillStyle = "#d5b86d";
        ctx.fillRect(exit.x * t, exit.y * t, t, t);
      }
    }
    if (onSelect) {
      ctx.fillStyle = "rgba(135, 140, 145, 0.42)";
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < columns; x++)
          if (!(selectionAllowed || canPlaceChallenge)(map, x, y))
            ctx.fillRect(x * t, y * t, t, t);
    }
    const portals = portalTiles(map).map((p) => p.location);
    ctx.strokeStyle = "#77d8e3";
    ctx.lineWidth = 2;
    for (const p of portals) {
      ctx.strokeRect(p.x * t + 2, p.y * t + 2, t - 4, t - 4);
    }
    for (const p of transportTiles(map)) {
      ctx.fillStyle = "#9b8bff55";
      ctx.fillRect(p.x * t + 2, p.y * t + 2, t - 4, t - 4);
      ctx.strokeStyle = "#c4adff";
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x * t + 2, p.y * t + 2, t - 4, t - 4);
      ctx.fillStyle = "#eee1ff";
      ctx.font = p.label ? "bold 10px Arial" : "bold 17px Arial";
      ctx.textAlign = "center";
      if (p.label && (p.lock || p.label.length > 3)) {
        ctx.strokeStyle = "#102532";
        ctx.lineWidth = 3;
        ctx.strokeText(p.label, p.x * t + 12, p.y * t - 2, 88);
        ctx.fillText(p.label, p.x * t + 12, p.y * t - 2, 88);
        ctx.lineWidth = 2;
      } else {
        ctx.fillText(p.label || "⇄", p.x * t + 12, p.y * t + (p.label ? 15 : 18), t - 6);
      }
    }
    for (const p of [...portalTiles(map).map(p => ({...p,...p.location})), ...transportTiles(map)]) {
      if (!p.lock) continue;
      const open = unlockedTransports.includes(p.id);
      ctx.fillStyle = open ? "#4ade80" : p.lock.type === "key" ? KEY_PALETTE[p.lock.color as keyof typeof KEY_PALETTE] : "#c084fc";
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 2;
      ctx.fillRect(p.x * t + 6, p.y * t + 10, 12, 10);
      ctx.beginPath(); ctx.arc(p.x * t + 12, p.y * t + 10, 5, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = "#102532"; ctx.font = "bold 10px Arial"; ctx.textAlign = "center";
      ctx.fillText(open ? "✓" : "•", p.x * t + 12, p.y * t + 18);
    }
    for (const q of challenges) {
      if (q.map !== map) continue;
      const location = dragPreview?.id === q.id ? dragPreview : q.location;
      const a = location.x * t + 12,
        b = location.y * t + 12;
      const distance =
        Math.abs(pos.x - q.location.x) + Math.abs(pos.y - q.location.y);
      if (q.icon === "boss") {
        const bounds = challengeBounds(q, t, location);
        drawBossIcon(ctx, bounds.left, bounds.top, bounds.width, q.bossStyle, bossSprites[q.bossStyle || "classic"]);
        continue;
      }
      ctx.fillStyle = distance <= 3 ? "#d6a44e" : "#bed5db";
      ctx.fillRect(a - 2, b - 6, 4, 12);
      ctx.fillRect(a - 6, b - 2, 12, 4);
      ctx.fillStyle = "#fff6cc";
      ctx.fillRect(a - 2, b - 2, 4, 4);
    }

    if (onSelect) {
      ctx.strokeStyle = "#456d7b66";
      ctx.lineWidth = 1;
      for (let x = 0; x <= columns; x++) {
        ctx.beginPath();
        ctx.moveTo(x * t, 0);
        ctx.lineTo(x * t, c.height);
        ctx.stroke();
      }
      for (let y = 0; y <= rows; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * t);
        ctx.lineTo(c.width, y * t);
        ctx.stroke();
      }
      const selected = challenges.find(q => q.id === selectedChallengeId && q.map === map);
      ctx.fillStyle = "#f5cf7544";
      ctx.strokeStyle = "#eab950";
      ctx.lineWidth = 3;
      drawChallengeFootprint(ctx, selected, t, pos);
      if (dragPreview) {
        const valid = (selectionAllowed || canPlaceChallenge)(map, dragPreview.x, dragPreview.y);
        ctx.fillStyle = valid ? "#4ade8055" : "#f8717155";
        ctx.strokeStyle = valid ? "#4ade80" : "#f87171";
        drawChallengeFootprint(ctx, challenges.find(q => q.id === dragPreview.id), t, dragPreview);
      }
    }
    if (onSelect) {
      ctx.fillStyle = "#264954";
      ctx.fillRect(pos.x * t + 9, pos.y * t + 34, 6, 3);
    }
  }, [
    paintedFloor, columns, rows, bossSprites,
    background,
    map,
    pos,
    challenges,
    solved,
    onSelect,
    selectionAllowed,
    selectedChallengeId,
    unlockedTransports,
    dragPreview,
  ]);
  return (
    <div className={onSelect ? "world world-editor" : "world"}>
      <div className="map-viewport" style={{ background: room?.wall }}>
      <div className="world-surface" ref={surfaceRef} style={{ ...gridStyle(view), width: `${columns / view.width * 100}%` }}>
        <canvas
          ref={ref}
          width={columns * 24}
          height={rows * 24}
          className={onChallengeDrop ? "challenge-drag-enabled" : undefined}
          style={dragPreview ? { cursor: "grabbing" } : undefined}
          tabIndex={onSelect ? 0 : undefined}
          onPointerDown={onChallengeDrop ? e => {
            suppressClick.current = false;
            if (e.button !== 0 || !e.isPrimary) return;
            const tile = tileAt(e.currentTarget, e.clientX, e.clientY);
            const selected = challenges.find(c => c.id === selectedChallengeId && c.map === map && challengeTiles(c).some(p => p.x === tile.x && p.y === tile.y));
            if (!selected) return;
            e.currentTarget.focus({ preventScroll: true });
            drag.current = { id: selected.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, offsetX: tile.x - selected.location.x, offsetY: tile.y - selected.location.y, active: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          } : undefined}
          onPointerMove={onChallengeDrop ? e => {
            const current = drag.current;
            if (!current || e.pointerId !== current.pointerId) return;
            if (!current.active && Math.hypot(e.clientX - current.startX, e.clientY - current.startY) < 4) return;
            current.active = true;
            e.preventDefault();
            const tile = tileAt(e.currentTarget, e.clientX, e.clientY);
            setDragPreview({ id: current.id, x: tile.x - current.offsetX, y: tile.y - current.offsetY });
          } : undefined}
          onPointerUp={onChallengeDrop ? e => {
            const current = drag.current;
            if (!current || e.pointerId !== current.pointerId) return;
            drag.current = null;
            setDragPreview(null);
            if (current.active) {
              suppressClick.current = true;
              const tile = tileAt(e.currentTarget, e.clientX, e.clientY);
              onChallengeDrop(current.id, tile.x - current.offsetX, tile.y - current.offsetY);
            }
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          } : undefined}
          onPointerCancel={onChallengeDrop ? cancelDrag : undefined}
          onLostPointerCapture={onChallengeDrop ? cancelDrag : undefined}
          onClick={
            onSelect
              ? (e) => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  const r = e.currentTarget.getBoundingClientRect();
                  onSelect(
                    Math.min(
                      columns - 1,
                      Math.floor(((e.clientX - r.left) / r.width) * columns),
                    ),
                    Math.min(
                      rows - 1,
                      Math.floor(((e.clientY - r.top) / r.height) * rows),
                    ),
                  );
                }
              : undefined
          }
          onKeyDown={
            onSelect
              ? (e) => {
                  if (e.key === "Escape" && drag.current) { e.preventDefault(); cancelDrag(); return; }
                  if (drag.current) return;
                  const dirs: Record<string, number[]> = {
                    ArrowUp: [0, -1],
                    ArrowDown: [0, 1],
                    ArrowLeft: [-1, 0],
                    ArrowRight: [1, 0],
                  };
                  const d = dirs[e.key];
                  if (d) {
                    e.preventDefault();
                    onSelect(
                      Math.max(0, Math.min(columns - 1, pos.x + d[0])),
                      Math.max(0, Math.min(rows - 1, pos.y + d[1])),
                    );
                  }
                }
              : undefined
          }
          aria-label={
            onSelect
              ? `${selectionLabel || "Challenge location picker"}: ${mapName(map)}. Click a tile or use arrow keys to choose a location.${onChallengeDrop ? " Select a challenge, then drag it to move. Escape cancels a drag." : ""}`
              : `Exploration map: ${mapName(map)}. Use arrow keys or WASD to move, Enter to search, and walk into doorways to enter or exit.`
          }
        />
        {!onSelect && <div className={`explorer-sprite${hero.administrator ? " is-administrator" : ""}`} aria-hidden="true">
          <canvas ref={explorerRef} width={960} height={672} />
        </div>}
        {!onSelect && view.canFollow && overview && <div className="overview-position" aria-hidden="true" />}
        {!onSelect && <div className="solved-challenge-layer" aria-label="Solved challenges on this map">
          {challenges.filter(q => q.map === map && solved.includes(q.id)).map(q => (
            <button key={q.id} type="button" className="solved-challenge-marker"
              aria-label={`Show solved challenge name at ${q.location.x}, ${q.location.y}`}
              aria-haspopup="dialog" onClick={() => setSelectedSolvedId(q.id)}
              style={{left:tileX(q.location.x),top:tileY(q.location.y),width:tileX(challengeSize(q)),height:tileY(challengeSize(q))}}>
              <svg className="solved-challenge-check" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#102c25"/><path d="M4 8l3 3 5-6" fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          ))}
        </div>}
        {!onSelect && solveShines.map((shine) => (
          <div key={shine.key} className="challenge-solve-shine" role="status" aria-label="A challenge was solved" style={{ left: tileX(shine.x + 0.5), top: tileY(shine.y + 0.5) }}>✦</div>
        ))}
        {!onSelect && solveShines.length > 0 && (
          <div key={`${map}:${solveShines.at(-1)!.key}`} className="map-solve-flash" aria-hidden="true" />
        )}
        <div className="entity-map-layer">{entities.filter(e => e.map === map).map(e => <EntityMarker key={e.id} entity={e} character={characters.find(c => c.id === e.characterId)} revealInvisible={!!onSelect} showName={!!onSelect || entityInInteractionRange(e, map, pos.x, pos.y)} />)}</div>
        {!onSelect && selfPlayer && <PlayerMapLayer
          map={map} players={players} challenges={challenges} pos={pos}
          selfPlayer={selfPlayer} selfMarkers={selfMarkers} characters={characters}
          adminSprite={adminSprite} messageCount={messageCount}
          onOpenMessages={onOpenMessages} onPlayerSelect={onPlayerSelect}
          teamEmojis={teamEmojis} emojiCombos={emojiCombos}
        />}
        {!onSelect && <>
          <MapSolveCelebration celebration={solveCelebration} map={map} world={activeWorld} />
          <EntityEmojiEffects viewBox={gridViewBox(view)} active={entityReaction} map={map} pos={pos} />
        </>}
      </div>
      </div>
      {!onSelect && <TeamEmojiNotices events={teamEmojis} combos={emojiCombos} />}
      {!onSelect && view.canFollow && <button type="button" className="map-zoom"
        onClick={() => setOverview(value => !value)}>
        {overview ? "Follow player" : "Full map"}
      </button>}
      {!onSelect && <Dialog open={!!selectedSolved} onOpenChange={open => { if (!open) setSelectedSolvedId(null); }}>
        <DialogContent className="challenge-dialog"><DialogHeader><DialogTitle>{selectedSolved?.object}</DialogTitle><DialogDescription>You have solved this challenge.</DialogDescription></DialogHeader></DialogContent>
      </Dialog>}
      <div className="map-label">
        <span className="live-dot" /> {mapName(map).toUpperCase()}{" "}
        <span>{map === activeWorld.startMap ? "WORLD MAP" : "INTERIOR"}</span>
      </div>
      <div className="map-bottom">
        <span>
          <MapPin size={15} /> {pos.x}, {pos.y}
        </span>
      </div>
      {!onSelect && (
        <div className="dpad">
          <button aria-label="Move north" onClick={() => onMove(0, -1)}>
            ▲
          </button>
          <div>
            <button aria-label="Move west" onClick={() => onMove(-1, 0)}>
              ◀
            </button>
            <button aria-label="Move south" onClick={() => onMove(0, 1)}>
              ▼
            </button>
            <button aria-label="Move east" onClick={() => onMove(1, 0)}>
              ▶
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export function Portrait({ hero }: { hero: Character }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const image = useSprite(hero.sprite);
  // The canvas persists when selection or theme artwork changes.
  useLayoutEffect(() => {
    const c = ref.current!.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, 100, 100);
    drawCharacter(c, 50, 50, hero, image, 85);
  }, [hero, image]);
  return (
    <canvas
      ref={ref}
      width={100}
      height={100}
      className={`portrait${hero.administrator ? " administrator-portrait" : ""}`}
      aria-label={hero.name}
    />
  );
}
export function AdminAvatarPreview({ sprite = null }: { sprite?: string | null } = {}) { return <Portrait hero={administratorAppearance(sprite)} />; }
export default function Game() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [hero, setHero] = useState<Hero>("web"),
    [mode, setMode] = useState("register"),
    [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [challenges, setChallenges] = useState<Challenge[]>([]),
    [archivedChallenges, setArchivedChallenges] = useState<Challenge[]>([]),
    [solved, setSolved] = useState<string[]>([]),
    [score, setScore] = useState(0),
    [place, setPlace] = useState<Place>({ map: "town", pos: { x: 18, y: 20 } }),
    [active, setActive] = useState<Challenge | null>(null),
    [answer, setAnswer] = useState(""),
    [feedback, setFeedback] = useState(""),
    [feedbackStatus, setFeedbackStatus] = useState<"success" | "incorrect" | "error">("error"),
    [hintMessage, setHintMessage] = useState(""),
    [notice, setNotice] = useState("Follow the paths. Look for a glimmer."),
    [muted, setMuted] = useState(false);
  const { map, pos } = place;
  const audio = useRef<AudioContext | null>(null);
  const soundBuffers = useRef(new Map<string, Promise<AudioBuffer>>());
  const soundGeneration = useRef(0);
  const mapSoundGeneration = useRef(0);
  const previousSoundMap = useRef<string | null>(null);
  const music = useRef<MidiPlayer | null>(null);
  const [config, setConfig] = useState<GameConfig | null>(null);
  const [immersive, setImmersive] = useState(false);
  const scene = config?.theme.studio?.scenes.find((s) => s.map === map);
  const showing3D = immersive && !!scene;
  const [audioError, setAudioError] = useState("");
  const [audioBusy, setAudioBusy] = useState(false);
  const mapMusic = config?.theme.world.maps.find(m => m.id === map)?.music;
  const mapMusicVolume = soundVolume(config?.theme.sounds, "music", map, config?.audio.volume);
  const heroes = config?.characters || [];
  const [canAdmin, setCanAdmin] = useState(false);
  const [inventory, setInventory] = useState<Inventory>({keys:[],incantations:[]});
  const [unlockedTransports, setUnlockedTransports] = useState<string[]>([]);
  const [expeditionComplete, setExpeditionComplete] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [lockedTransport, setLockedTransport] = useState<LockedTransport | null>(null);
  const [talkingTo, setTalkingTo] = useState<EntitySummary | null>(null);
  const [entityReaction,setEntityReaction]=useState<ActiveEntityReaction|null>(null);
  useEffect(()=>{
    if(!entityReaction)return;
    const timeout=setTimeout(()=>setEntityReaction(null),Math.max(0,entityReaction.expiresAt-Date.now()));
    return()=>clearTimeout(timeout);
  },[entityReaction]);
  const [choosingInteraction, setChoosingInteraction] = useState(false);
  const [cutsceneQueue, setCutsceneQueue] = useState<Cutscene[]>([]);
  const cutsceneRequests = useRef(new Set<string>());
  const playbackSession = useRef(0);
  const cutscene = cutsceneQueue[0];
  const cutsceneOpen = !!cutscene;
  async function playCutscene(q: Challenge, phase: "discovery" | "solve", replay = false) {
    const key = `${q.id}:${phase}`;
    if (!replay && cutsceneRequests.current.has(key)) return;
    if (!replay) cutsceneRequests.current.add(key);
    const session = playbackSession.current;
    try {
      const r = await fetch("/api/game", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cutscene", id: q.id, phase, replay }),
      });
      const d = await r.json() as { play: boolean; url?: string; error?: string };
      if (!r.ok) throw Error(d.error || "The cutscene could not be opened.");
      if (session === playbackSession.current && d.play && d.url) {
        const url = d.url;
        setCutsceneQueue(queue => [...queue, { id: q.id, object: q.object, phase, url, playbackId: clientUuid() }]);
      }
    } catch (e) {
      if (session === playbackSession.current) {
        cutsceneRequests.current.delete(key);
        setNotice((e as Error).message);
      }
    }
  }
  function openChallenge(q: Challenge) {
    setChoosingInteraction(false);
    playEventSound("discovery");
    const session = playbackSession.current;
    setActive(q);
    setAnswer(q.submission?.answer || "");
    setFeedback("");
    setFeedbackStatus("error");
    setHintMessage("");
    void (async () => {
      try {
        const r = await fetch("/api/game", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: q.id, action: "discover" }),
        });
        const d = await r.json() as GameResponse;
        if (session !== playbackSession.current) return;
        if (!r.ok) throw Error(d.error || "Could not save discovery. Open this challenge again to retry.");
        const latest = d.challenges.find(c => c.id === q.id);
        if (latest?.discoveryVideo && !latest.discoveryCutsceneSeen) await playCutscene(latest, "discovery");
        if (session === playbackSession.current) applyGame(d);
      } catch (e) { if (session === playbackSession.current) setNotice((e as Error).message); }
    })();
  }
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [team, setTeam] = useState<Team | null>(null);
  const [playerTile, setPlayerTile] = useState<{
    map: string;
    x: number;
    y: number;
    players: NearbyPlayer[];
  } | null>(null);
  const [teamPanelOpen, setTeamPanelOpen] = useState(false),
    [selectedTeam, setSelectedTeam] = useState<string | null>(null),
    [teamMessageMode, setTeamMessageMode] = useState<"text" | "emoji">("emoji"),
    [readMessagesAt, setReadMessagesAt] = useState(0);
  const solveCelebrations = useSolveCelebrations(cutsceneOpen || !!active || inventoryOpen || !!lockedTransport || !!talkingTo || choosingInteraction || scoreboardOpen || !!playerTile || teamPanelOpen);
  const personalMutes = usePersonalMutes(user?.username, !!playerTile || teamPanelOpen);
  function openTeam(id: string | null, mode: "text" | "emoji" = "emoji") {
    setSelectedTeam(id);
    setTeamMessageMode(mode);
    setTeamPanelOpen(true);
  }
  useEffect(() => {
    let at = 0;
    try { if (user) at = savedMessageReadAt(localStorage, user.username); } catch {}
    setReadMessagesAt(at);
  }, [user?.username]);
  function markMessagesRead(at: number) {
    setReadMessagesAt(previous => Math.max(previous, at));
    try { if (user) saveMessageReadAt(localStorage, user.username, at); } catch {}
  }
  const inWorld = showing3D && !!user && (canAdmin || !!team);
  const presence = usePlayerPresence(
    user?.username,
    !!user && (canAdmin || !!team),
    map,
    pos,
    config?.themeRevision,
    inWorld,
    readMessagesAt,
    kind => playEventSound(kind === "high-five" ? "highFive" : "doubleWow"),
  );
  const chatRef = useRef<ChatHandle>(null);
  function showPlayer(p: NearbyPlayer) {
    setPlayerTile({ map, x: p.x, y: p.y, players: [p] });
  }
  const conversationInbox = useConversationInbox(user?.username, canAdmin ? "admin" : team?.id, !!user && (canAdmin || !!team), inWorld);
  const privateLinks = user ? conversationInbox.direct.filter(c => c.expiresAt).map(c => ({
    id: "dm-" + c.latest, outgoing: c.outgoing, expiresAt: c.expiresAt,
    sender: c.outgoing ? user.username : c.username, toUser: c.outgoing ? c.username : user.username,
  })) : [];
  const nearbyAllowed = presence.visibility !== "off" &&
    (presence.features.messaging || (!canAdmin && presence.visibility === "all" && presence.features.everyone.messaging));
  const chatTeam = !canAdmin && presence.features.messaging ? team?.id : undefined;
  const currentReaction = entityReaction?.entity.map === map ? entityReaction : null;
  const action = isAvatarAction(presence.selfEmote?.emoji) ? presence.selfEmote : undefined;
  const dance = isDanceEmote(action?.emoji);
  const lastCelebrated = useRef<SolveCelebration | null>(null);
  const celebration = solveCelebrations.current;
  const { sendEmote } = presence;
  useEffect(() => {
    // The celebration queue waits for dialogs and cutscenes. Resuming the same
    // card after another dialog must not start a second dance.
    if (!celebration || celebration === lastCelebrated.current) return;
    lastCelebrated.current = celebration;
    if (inWorld && user) sendEmote(victoryDance(celebration, user.username));
  }, [celebration, inWorld, sendEmote, user]);
  const hasUnreadMessages = conversationInbox.unreadCount > 0;
  function openMessages() {
    const inbox = canAdmin ? "instructors" : team?.id;
    if (!inbox) return;
    setPlayerTile(null);
    openTeam(null);
  }
  const [entities, setEntities] = useState<EntitySummary[]>([]);
  const [designs, setDesigns] = useState<Record<string, unknown>>({});
  function applyGame(d: GameState) {
    const journal = [...d.challenges, ...(d.archivedChallenges ?? [])];
    solveCelebrations.observe(d.celebrationProgress, journal);
    setArchivedChallenges(d.archivedChallenges ?? []);
    setEntities(d.entities || []);
    setDesigns(d.designs || {});
    setInventory(d.inventory || {keys:[],incantations:[]});
    setUnlockedTransports(d.unlockedTransports || []);
    setExpeditionComplete(!!d.expeditionComplete);
    setChallenges(d.challenges);
    setSolved(d.solved);
    setScore(d.score);
    setActive((previous) =>
      previous ? journal.find((c) => c.id === previous.id) || null : null,
    );
    for (const q of journal) {
      if (d.solved.includes(q.id) && q.solveVideo && !q.solveCutsceneSeen) void playCutscene(q, "solve");
    }
  }
  function musicError(e: Error) {
    soundGeneration.current++;
    music.current?.dispose();
    music.current = null;
    setAudioError(e.message);
    setMuted(true);
  }
  useEffect(() => {
    let live = true;
    const failed = (e: Error) => { if (live) musicError(e); };
    if (!config || muted || cutsceneOpen) {
      void music.current?.mute().catch(failed);
      if (muted) void audio.current?.suspend().catch(failed);
      return () => { live = false; };
    }
    try {
      if (config.audio.midi || config.audio.playlist?.length) {
        music.current ??= new MidiPlayer(mapMusic
          ? { ...config.audio, midi: mapMusic, playlist: [{ name: mapMusic, midi: mapMusic }] }
          : config.audio, musicError);
        music.current.setVolume(mapMusicVolume);
        if (mapMusic) void music.current.selectTrack(mapMusic).catch(failed);
      }
      // Some browsers allow immediate audio; others require a real interaction.
      void music.current?.playIfAllowed().catch(failed);
      const stopListening = () => {
        window.removeEventListener("pointerdown", activate, true);
        window.removeEventListener("keydown", activate, true);
      };
      const activate = (event: Event) => {
        if (event.target instanceof Element && event.target.closest("#game-sound-toggle")) return;
        try {
          audio.current ??= new AudioContext();
          // Resume both contexts inside the gesture, before any asynchronous load.
          void Promise.all([music.current?.play(), audio.current.resume()])
            .then(stopListening).catch(failed);
        } catch (e) { failed(e as Error); }
      };
      window.addEventListener("pointerdown", activate, true);
      window.addEventListener("keydown", activate, true);
      return () => { live = false; stopListening(); };
    } catch (e) { failed(e as Error); }
    return () => { live = false; };
  }, [config?.audio, cutsceneOpen, muted, mapMusic, mapMusicVolume]);
  useEffect(() => {
    if (user && presence.gameRevision !== undefined) void loadGame().catch((e) => setNotice(e.message));
  }, [presence.gameRevision]);
  async function loadGame() {
    const session = playbackSession.current;
    const r = await fetch("/api/game");
    const d = (await r.json()) as GameResponse;
    if (!r.ok) throw Error(d.error || "Could not load expedition.");
    if (session === playbackSession.current) applyGame(d);
  }
  useEffect(() => {
    Promise.all([
      fetch("/api/config").then(async (r) => {
        if (!r.ok) throw Error("Configuration is unavailable.");
        return (await r.json()) as GameConfig;
      }),
      fetch("/api/auth").then(
        async (r) =>
          (await r.json()) as {
            error?: string;
            admin?: boolean;
            user: User | null;
          },
      ),
    ])
      .then(async ([settings, d]) => {
        configureWorld(settings.theme.world);
        setPlace({
          map: settings.theme.world.startMap,
          pos: { ...mapInfo(settings.theme.world.startMap)!.spawn },
        });
        setConfig(settings);
        setHero(settings.characters[0].id);
        setMode(settings.allowRegistration ? "register" : "login");
        setCanAdmin(!!d.admin);
        if (d.error) throw Error(d.error);
        if (d.user) {
          setUser(d.user);
          setPlace({
            map: d.user.spawn.map,
            pos: { ...d.user.spawn.location },
          });
          await loadGame();
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    return () => {
      music.current?.dispose();
      music.current = null;
      if (audio.current) void audio.current.close();
      audio.current = null;
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    const refresh = async () => {
      try {
        const r = await fetch("/api/config");
        if (!r.ok) throw Error("Configuration is unavailable.");
        const latest = (await r.json()) as GameConfig;
        if (latest.themeRevision !== config?.themeRevision) {
          window.location.reload();
          return;
        }
        await loadGame();
      } catch (e) {
        setError((e as Error).message);
      }
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [!!user, config?.themeRevision]);
  async function toggleMusic() {
    if (audioBusy) return;
    setAudioError("");
    setAudioBusy(true);
    try {
      if (!muted) {
        soundGeneration.current++;
        await music.current?.mute();
        if (audio.current) await audio.current.suspend();
        setMuted(true);
      } else {
        if (config && (config.audio.midi || config.audio.playlist?.length)) {
          music.current ??= new MidiPlayer(mapMusic
            ? { ...config.audio, midi: mapMusic, playlist: [{ name: mapMusic, midi: mapMusic }] }
            : config.audio, musicError);
          music.current.setVolume(mapMusicVolume);
          if (mapMusic) await music.current.selectTrack(mapMusic);
        }
        audio.current ??= new AudioContext();
        await Promise.all([cutsceneOpen ? undefined : music.current?.play(), audio.current.resume()]);
        setMuted(false);
      }
    } catch (e) {
      music.current?.dispose();
      music.current = null;
      setMuted(true);
      setAudioError((e as Error).message);
    } finally {
      setAudioBusy(false);
    }
  }
  function playSound(src: string | null | undefined, delaySeconds = 0, mapSpecific = false, volume = 0.25) {
    if (!src || muted || volume === 0) return;
    try {
      audio.current ??= new AudioContext();
      const context = audio.current;
      if (context.state === "suspended") void context.resume();
      const generation = soundGeneration.current;
      const mapGeneration = mapSoundGeneration.current;
      let buffer = soundBuffers.current.get(src);
      if (!buffer) {
        buffer = fetch(src).then(async response => {
          if (!response.ok) throw Error("Sound could not be loaded.");
          return context.decodeAudioData(await response.arrayBuffer());
        });
        soundBuffers.current.set(src, buffer);
      }
      void buffer.then(decoded => {
        if (audio.current !== context || context.state === "closed" || generation !== soundGeneration.current || (mapSpecific && mapGeneration !== mapSoundGeneration.current)) return;
        const source = context.createBufferSource(), gain = context.createGain();
        source.buffer = decoded;
        gain.gain.value = volume;
        source.connect(gain);
        gain.connect(context.destination);
        source.onended = () => { source.disconnect(); gain.disconnect(); };
        source.start(context.currentTime + delaySeconds);
      }).catch(() => { soundBuffers.current.delete(src); });
    } catch { /* A sound effect must not interrupt the game. */ }
  }
  function playEventSound(event: string, delaySeconds = 0) {
    playSound(config?.theme.sounds?.events[event], delaySeconds, false, soundVolume(config?.theme.sounds, "events", event));
  }
  useEffect(() => {
    if (!user || !config) { previousSoundMap.current = null; soundGeneration.current++; mapSoundGeneration.current++; return; }
    if (previousSoundMap.current !== map) mapSoundGeneration.current++;
    if (previousSoundMap.current && previousSoundMap.current !== map) playEventSound("transport");
    if (!previousSoundMap.current) playEventSound("spawn");
    if (previousSoundMap.current !== map) playSound(config.theme.sounds?.maps[map], 0.35, true, soundVolume(config.theme.sounds, "maps", map));
    previousSoundMap.current = map;
  }, [map, user?.username, config?.theme.sounds]);
  useEffect(() => {
    setNotice(
      place.travel?.at(-1)?.to === map
        ? `Arrived in ${mapName(map)}. The purple return tile near this map’s entrance leads back to the stairway in ${mapName(place.travel.at(-1)!.from)}. Step away from a stair tile and back onto it to use it again.`
        : map === activeWorld.startMap
          ? "Follow the paths. Cyan doorways enter buildings; purple transport tiles change maps."
          : `Welcome to ${mapName(map)}. Search for clues, then use the exit to return.`,
    );
  }, [map, place.travel]);
  function crossTile(from: Place, dx: number, dy: number): Place {
    const { map, pos } = from;
    const link = transitionAt(map, pos.x + dx, pos.y + dy);
    if (link?.lock && !unlockedTransports.includes(link.id)) {
      setLockedTransport({id:link.id,name:link.name || `${mapName(map)} → ${mapName(link.to)}`,lock:link.lock,map,x:pos.x,y:pos.y,dx,dy});
      playEventSound("lockedRoute");
      return from;
    }
    return step(from, dx, dy, unlockedTransports, challenges);
  }
  function enterTile(next: Place) {
    setPlace(next);
    playEventSound("footsteps");
  }
  const canMove = !!user && (canAdmin || !!team) && !active && !cutscene &&
    !inventoryOpen && !lockedTransport && !talkingTo && !choosingInteraction && !teamPanelOpen && !playerTile;
  function move(dx: number, dy: number) {
    if (!canMove) return;
    const next = crossTile(place, dx, dy);
    if (next !== place) enterTile(next);
  }
  useHeldMovement(move, canMove && !showing3D);
  const movement = useFreeMovement(inWorld, canMove, place, crossTile, enterTile, presence.reportPosition);
  async function unlockRoute(phrase: string) {
    if (!lockedTransport) return;
    const target = lockedTransport;
    const session = playbackSession.current;
    const r = await fetch("/api/game", { method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"unlock-transport",id:target.id,phrase}) });
    const d = await r.json() as GameResponse;
    if (!r.ok) throw Error(d.error || "This route could not be unlocked.");
    if (session !== playbackSession.current) return;
    applyGame(d);
    playEventSound("routeUnlocked");
    if (place.map === target.map && place.pos.x === target.x && place.pos.y === target.y) {
      const next = step(place, target.dx, target.dy, d.unlockedTransports, d.challenges);
      if (next !== place) { setPlace(next); playEventSound("footsteps"); }
    }
    setLockedTransport(null);
  }
  const { options: nearby, prompts } = useMemo(() => nearbyInteractions({
    map, pos, entities, challenges, solved, designs, unlocked: unlockedTransports,
    transitionAt: showing3D ? transitionAt : undefined,
  }), [map, pos, entities, challenges, solved, designs, unlockedTransports, showing3D]);
  // A teammate can finish the last available challenge while the chooser is open.
  if (choosingInteraction && !nearby.length) setChoosingInteraction(false);

  function interact(key: string, fromSearch = false) {
    // Resolve again against the current tile and game state when a tap ends.
    const option = nearby.find(item => item.key === key);
    if (!option || (!fromSearch && (!canMove || option.hidden))) return;
    setChoosingInteraction(false);
    if (option.direction) {
      crossTile(place, option.direction.dx, option.direction.dy);
    } else if (option.kind === "entity") {
      const entity = entities.find(e => e.id === option.id);
      if (entity) { setTalkingTo(entity); playEventSound("interaction"); }
    } else {
      const challenge = challenges.find(c => c.id === option.id);
      if (challenge) openChallenge(challenge);
    }
  }
  function search() {
    if (!canMove) return;
    if (nearby.length > 1 && (showing3D || nearby.some(option => option.kind === "entity"))) {
      setChoosingInteraction(true);
    } else if (nearby.length) {
      interact(nearby[0].key, true);
    } else if (
      config?.theme.title === "North Pole Quest" &&
      map === "castle" &&
      Math.abs(pos.x - 20) + Math.abs(pos.y - 8) <= 3
    ) {
      setNotice(
        "Santa Claus: Ho ho ho! Welcome to my Christmas castle. Explore the rooms, and keep an eye out for hidden treasures.",
      );
      playEventSound("interaction");
    } else {
      playEventSound("searchEmpty");
      setNotice(
        expeditionComplete
          ? "All treasures found! Your expedition is complete."
          : showing3D ? "Move closer to a character or a glowing object. Search for hidden items underfoot."
            : "Nothing here yet. Search near a sparkle or a character’s speech bubble.",
      );
    }
  }
  useEffect(() => {
    if (!user || (!canAdmin && !team)) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (
        target?.closest(
          "input,textarea,select,[contenteditable=true]",
        ) ||
        active ||
        document.querySelector('[role="dialog"],dialog[open]') ||
        teamPanelOpen ||
        playerTile
      )
        return;
      if (e.key === "Enter") {
        if (
          e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229 ||
          e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
          target?.closest('button,a[href],summary,form,[role="button"],[role="link"],[contenteditable]:not([contenteditable="false"])')
        ) return;
        e.preventDefault();
        search();
      }
      if (inWorld && e.key.toLowerCase() === "b" && !e.repeat && !e.isComposing &&
          !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && !dance) {
        e.preventDefault();
        sendEmote(DANCE_EMOTE);
      }
      if (inWorld && e.key.toLowerCase() === "r" && !e.repeat && !e.isComposing &&
          !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setReactionsOpen(true);
      }
      if (inWorld && e.key.toLowerCase() === "i" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setInventoryOpen(true);
      }
      if (e.key.toLowerCase() === "m" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openMessages();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    user,
    inWorld,
    dance,
    sendEmote,
    active,
    cutscene,
    inventoryOpen,
    lockedTransport,
    talkingTo,
    entities,
    choosingInteraction,
    showing3D,
    nearby,
    config,
    unlockedTransports,
    map,
    pos,
    challenges,
    solved,
    canAdmin,
    team,
    teamPanelOpen,
    playerTile,
    selectedTeam,
    readMessagesAt,
    presence.latestMessageAt,
  ]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, hero, mode }),
      });
      const d = (await r.json()) as {
        error?: string;
        user: User;
        challenges: Challenge[];
        solved: string[];
        score: number;
        correct: boolean;
      };
      if (!r.ok) throw Error(d.error);
      setUser(d.user);
      setCanAdmin((d as typeof d & { admin?: boolean }).admin || false);
      setPassword("");
      setPlace({ map: d.user.spawn.map, pos: { ...d.user.spawn.location } });
      setActive(null);
      await loadGame();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!active) return;
    setBusy(true);
    try {
      const r = await fetch("/api/game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: active.id,
          answer,
          revision: active.submission?.revision || 0,
        }),
      });
      const d = (await r.json()) as GameResponse;
      if (!r.ok) throw Error(d.error || "Please sign in again.");
      setFeedbackStatus(d.correct || d.submitted ? "success" : "incorrect");
      if (d.submitted) {
        applyGame(d);
        playEventSound("submitted");
        setFeedback(
          "Response saved for admin review. You can update it until graded.",
        );
      } else if (d.correct) {
        const gainedKeys = (d.inventory?.keys || []).filter(color => !inventory.keys.includes(color));
        const gainedPhrases = (d.inventory?.incantations || []).filter(phrase => !inventory.incantations.includes(phrase));
        const gained = [...gainedKeys.map(color => `${color} key`), ...(gainedPhrases.length ? [`${gainedPhrases.length} incantation${gainedPhrases.length === 1 ? "" : "s"}`] : [])];
        applyGame(d);
        playEventSound(active.icon === "boss" ? "bossSolved" : "correct");
        if (gainedKeys.length) playEventSound("keyObtained", 0.5);
        if (gainedPhrases.length) playEventSound("incantationObtained", gainedKeys.length ? 1 : 0.5);
        if (d.expeditionComplete && !expeditionComplete) playEventSound("expeditionComplete", 1.5);
        setFeedback(`Treasure collected! +${d.awardedPoints} points${gained.length ? `. Added to Inventory: ${gained.join(", ")}.` : ""}`);
        if (!inWorld) setNotice(`${active.object} collected. Keep exploring!`);
        setActive(null);
      } else {
        playEventSound("incorrect");
        setFeedback("Not quite. Take another look and try again.");
        // Others can see us now. Our own avatar is behind the retry dialog.
        if (inWorld) sendEmote(SAD_EMOTE, "others");
      }
    } catch (e) {
      setFeedbackStatus("error");
      setFeedback((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function unlockHint(hintId: string) {
    if (!active || busy) return;
    setBusy(true);
    setFeedback("");
    setFeedbackStatus("error");
    setHintMessage("");
    try {
      const r = await fetch("/api/game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "hint", id: active.id, hintId }),
      });
      const d = (await r.json()) as GameResponse;
      if (!r.ok)
        throw Error(
          d.error || "Your hint could not be unlocked. Please retry.",
        );
      applyGame(d);
      const h = d.challenges
        .find((c) => c.id === active.id)
        ?.hints.find((h) => h.id === hintId);
      if (h?.unlocked && !active.hints.some(previous => previous.id === hintId && previous.unlocked)) playEventSound("hintUnlocked");
      setHintMessage(
        h && hintCostLabel(h.cost, h.rewardCost) !== "Free"
          ? `Hint unlocked for ${hintCostLabel(h.cost, h.rewardCost)}. You have ${d.score} expedition points available.`
          : "Free hint unlocked.",
      );
    } catch (e) {
      setFeedback((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: unknown,
            opts: { signal: AbortSignal },
          ) => Promise<void> | void;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const controller = new AbortController();
    Promise.resolve(
      context.registerTool(
        {
          name: "read_expedition",
          description:
            "Read current explorer map, position, score, and collected treasures.",
          inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true },
          execute: (input: unknown) => {
            if (
              !input ||
              typeof input !== "object" ||
              Object.keys(input).length
            )
              throw Error("Expected an empty object");
            return {
              signedIn: !!user,
              map,
              position: pos,
              score,
              collected: solved,
            };
          },
        },
        { signal: controller.signal },
      ),
    ).catch(() => {});
    return () => controller.abort();
  }, [user, map, pos, score, solved]);
  const chosen =
    user && canAdmin
      ? administratorAppearance(config?.theme.adminSprite)
      : heroes.find((h) => h.id === (user?.hero || hero)) || heroes[0];
  const selfPlayer: NearbyPlayer | undefined = user
    ? {
        username: user.username,
        hero: user.hero,
        role: canAdmin ? "admin" : "student",
        x: pos.x,
        y: pos.y,
        team: team?.id || null,
        emote: presence.selfEmote,
        speech: presence.selfSpeech,
        typingAt: presence.selfTypingAt,
        ...presence.self,
      }
    : undefined;
  return (
    <main className={inWorld ? "game-page in-world" : "game-page"}>
      <header className="player-header">
        <a className="brand" href="/">
          <span className="brand-icon">
            {config?.theme.badge === "cpu" ? (
              <Cpu size={24} />
            ) : config?.theme.badge === "snowflake" ? (
              <Snowflake size={24} />
            ) : (
              <Compass size={24} />
            )}
          </span>{" "}
          <span className="ctf-brand-name">
            CTF-RPG<small>{config?.theme.title || "North Pole Quest"}</small>
          </span>
        </a>
        <div className="header-right">
          {inWorld && <ReactionPicker open={reactionsOpen} setOpen={setReactionsOpen}
            onSelect={sendEmote} selected={presence.selfEmote?.emoji} />}
          {inWorld && <button type="button" className="hud-dance" aria-label="Dance" aria-keyshortcuts="B"
            title={dance ? "Dancing!" : "Dance (B)"} disabled={dance}
            onClick={() => {
              sendEmote(DANCE_EMOTE);
              document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus({ preventScroll: true });
            }}>
            <Music2 aria-hidden="true" />
          </button>}
          {user && <NotificationsInbox key={user.username} username={user.username} summary={presence.notifications} summaryPolling={presence.polling}/>}
          {user && (canAdmin || team) && (
            <button
              type="button"
              className="text-button game-messages-button"
              aria-haspopup="dialog"
              aria-label={hasUnreadMessages ? `Messages: ${conversationInbox.unreadCount} unread` : "Messages"}
              title="Open or reopen messages (M)"
              onClick={openMessages}
            >
              <MessageCircle size={17} aria-hidden="true" /> {inWorld ? null : "Messages"}
              {hasUnreadMessages && <span className="message-unread-count" aria-live="polite" aria-atomic="true">{conversationInbox.unreadCount}</span>}
            </button>
          )}
          {user && (canAdmin || team) && (
            <button
              className="text-button game-teams-button" aria-label="Teams" title="Teams"
              onClick={() => openTeam(null)}
            >
              {inWorld ? <Users /> : "Teams"}
            </button>
          )}
          {user &&
            (canAdmin ||
              (presence.scoreboard || config?.scoreboard)?.visibility !==
                "admins") && (
              <button id="scores-button" type="button" className="admin-link" aria-label="Scores" title="Scores" onClick={() => setScoreboardOpen(true)}>
                {inWorld ? <Trophy /> : "Scores"}
              </button>
            )}
          {canAdmin && (
            <a href="/admin/teams" className="admin-link" aria-label="Manage" title="Manage">
              {inWorld ? <Settings /> : "Manage"}
            </a>
          )}
          <button
            id="game-sound-toggle"
            className="icon-button"
            aria-label={muted ? "Enable sound" : "Mute sound"}
            onClick={toggleMusic}
            disabled={audioBusy || !config}
          >
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          {inWorld && <FullscreenToggle />}
          {user && (
            <button
              className="icon-button"
              title="Sign out" aria-label="Sign out"
              onClick={async () => {
                try {
                  const r = await fetch("/api/auth", { method: "DELETE" });
                  if (!r.ok) throw Error();
                  playbackSession.current += 1;
                  cutsceneRequests.current.clear();
                  solveCelebrations.reset();
                  setEntityReaction(null);
                  setCutsceneQueue([]);
                  setInventory({keys:[],incantations:[]});
                  setUnlockedTransports([]);
                  setExpeditionComplete(false);
                  setInventoryOpen(false);
                  setLockedTransport(null);
                  setTalkingTo(null);
                  setChoosingInteraction(false);
                  setUser(null);
                  setImmersive(false);
                  setTeamPanelOpen(false);
                  setSelectedTeam(null);
                  setReadMessagesAt(0);
                  setPlayerTile(null);
                  setActive(null);
                  setTeam(null);
                  setCanAdmin(false);
                  setPlace({
                    map: activeWorld.startMap,
                    pos: { ...mapInfo(activeWorld.startMap)!.spawn },
                  });
                  setError("");
                } catch {
                  setError("Could not sign out. Please retry.");
                }
              }}
            >
              <LogOut size={19} />
            </button>
          )}
        </div>
        <p className="edition">{config?.theme.description}</p>
      </header>
      <PlayerPopup
        tile={playerTile}
        onClose={() => setPlayerTile(null)}
        players={playerTile?.players || []}
        characters={heroes}
        adminSprite={config?.theme.adminSprite}
        canAdmin={canAdmin}
        personalMutes={personalMutes}
        viewerUsername={user?.username}
        viewerTeam={team?.id || null}
        onEmote={(emoji) => {
          presence.sendEmote(emoji);
          setPlayerTile(null);
        }}
        onTeamEmojiSent={event => {
          presence.sentTeamEmoji(event);
          conversationInbox.refresh();
          setPlayerTile(null);
        }}
        featureRevision={presence.features.revision}
        onMessage={(id, mode) => {
          setPlayerTile(null);
          openTeam(id, mode);
        }}
      />
      <TeamPanel
        inbox={conversationInbox}
        onMessageSent={inWorld ? presence.refreshChat : undefined}
        onEmojiSent={event => {
          presence.sentTeamEmoji(event);
        }}
        personalMutes={personalMutes}
        open={teamPanelOpen}
        onOpenChange={setTeamPanelOpen}
        selected={selectedTeam}
        initialMode={teamMessageMode}
        onSelect={id => { setSelectedTeam(id); setTeamMessageMode("emoji"); }}
        onRead={markMessagesRead}
      />
      {audioError && (
        <p role="status" className="audio-error">
          {audioError}
        </p>
      )}
      {user && !canAdmin && (
        <TeamSetup
          key={user.username}
          username={user.username}
          onChange={setTeam}
          onView={() => team && openTeam(team.id)}
          featureRevision={presence.features.revision}
        />
      )}
      {!user || !chosen ? (
        <section className="start">
          <div className="start-heading">
            <span className="eyebrow">A LITTLE WONDER. A BIG ADVENTURE.</span>
            <h1>
              Your expedition
              <br />
              starts here<span>✦</span>
            </h1>
            <p>Hidden treasures. Curious challenges. One world to explore.</p>
          </div>
          <form onSubmit={login} className="start-panel">
            <div className="form-top">
              <h2>
                {mode === "register"
                  ? "Choose your explorer"
                  : "Welcome back, explorer"}
              </h2>
              {config?.allowRegistration && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setMode(mode === "register" ? "login" : "register");
                    setError("");
                  }}
                >
                  {mode === "register"
                    ? "Already have an account?"
                    : "Create an account"}
                </button>
              )}
            </div>
            {
              <div className="heroes">
                {heroes.map((h) => (
                  <button
                    type="button"
                    key={h.id}
                    className={"hero-card " + (hero === h.id ? "selected" : "")}
                    onClick={() => setHero(h.id)}
                    aria-pressed={hero === h.id}
                  >
                    <Portrait hero={h} />
                    <span>{h.name}</span>
                    <small>{h.subtitle}</small>
                    <b>{hero === h.id ? "SELECTED" : "CHOOSE HERO"}</b>
                  </button>
                ))}
              </div>
            }
            <div className="account-fields">
              <label>
                Explorer username
                <input
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={24}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. snowexplorer"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </label>
              <button className="primary" disabled={busy || loading || !config}>
                {loading
                  ? "Preparing expedition…"
                  : busy
                    ? "Opening expedition…"
                    : mode === "register"
                      ? "Begin expedition"
                      : "Continue expedition"}
              </button>
            </div>
            <p className="save-note">
              {mode === "register"
                ? "Your hero stays with your account. Your points are saved as you explore."
                : "Choose any available explorer for your first sign-in. Your choice stays with your account. Administrators use their reserved admin appearance in the game."}
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
          </form>
          <footer>
            <span>
              <Compass size={16} /> EXPLORE AT YOUR OWN PACE
            </span>
            <span>Built for curious minds</span>
          </footer>
        </section>
      ) : canAdmin || team ? (
        <section className="game-layout">
          <div className="play-column">
            <div className="play-heading">
              <div>
                {showing3D && <small><MapPin size={13} />{config?.theme.title}</small>}
                <h1>{mapName(map)}</h1>
                {showing3D && <div className="hud-location">
                  <span>{pos.x}, {pos.y}</span>
                  <span role="status">{presence.status || (presence.visibility === "off" ? "Players hidden" :
                    <><Users size={14}/>{presence.players.length} {presence.visibility === "team" ? "teammate" : "other player"}{presence.players.length === 1 ? "" : "s"}</>)}</span>
                </div>}
              </div>
              <span className="region-pill">
                {config?.theme.badge === "cpu" ? (
                  <Cpu size={16} />
                ) : (
                  <Compass size={16} />
                )}{" "}
                {map === activeWorld.startMap ? "World map" : "Indoors"}
              </span>
            </div>
            {scene && (
              <div className="view-mode" role="group" aria-label="Exploration view">
                <button type="button" aria-pressed={!immersive} onClick={() => setImmersive(false)}><span className="hud-detail">Classic </span>2D</button>
                <button type="button" aria-pressed={immersive} onClick={() => setImmersive(true)}>Third-person 3D</button>
              </div>
            )}
            {scene && immersive ? (
              <ImmersiveMap
                scene={scene}
                travel={place.travel}
                designs={designs}
                unlockedRoutes={unlockedTransports}
                prompts={prompts}
                onInteract={interact}
                playerId={chosen.id}
                dance={action}
                self={selfPlayer}
                entityReaction={currentReaction}
                chatLinks={privateLinks.length ? [...(presence.chatLinks ?? []), ...privateLinks] : presence.chatLinks}
                teamEmojis={presence.teamEmojis}
                emojiCombos={presence.emojiCombos}
                onSelf={() => setReactionsOpen(true)}
                pos={pos}
                players={presence.players}
                challenges={challenges}
                entities={entities}
                solved={solved}
                movement={movement}
                onError={() => {
                  setImmersive(false);
                  setNotice("3D requires WebGL 2. Switched back to Classic 2D.");
                }}
                onPlayer={p => {
                  if (p.chatId && chatRef.current) chatRef.current.openPrivate({ chatId: p.chatId, username: p.username });
                  else showPlayer(p);
                }}
              />
            ) : <World
              hero={chosen}
              players={presence.players}
              selfMarkers={presence.self}
              messageCount={conversationInbox.unreadCount}
              onOpenMessages={openMessages}
              solveShines={presence.solveShines}
              teamEmojis={presence.teamEmojis}
              emojiCombos={presence.emojiCombos}
              solveCelebration={solveCelebrations.current}
              entityReaction={entityReaction}
              selfPlayer={selfPlayer}
              onPlayerSelect={(x, y) => {
                // Keep the selected players available until the popup is closed.
                setPlayerTile({
                  map, x, y,
                  players: [...presence.players, ...(selfPlayer ? [selfPlayer] : [])].filter(
                    (p) => p.x === x && p.y === y,
                  ),
                });
              }}
              characters={config?.theme.characters || heroes}
              bossSpritePaths={config?.theme.bossSprites}
              adminSprite={config?.theme.adminSprite}
              entities={entities}
              map={map}
              pos={pos}
              challenges={challenges}
              solved={solved}
              unlockedTransports={unlockedTransports}
              onMove={move}
            />}
            <div className="world-footer">
            <div className="avatar-marker-legend">
              <span>
                <i className={showing3D ? "immersive-teammate" : "halo-key"} aria-hidden="true" />
                Teammate
              </span>
              <span>
                <Crown size={16} aria-hidden="true" />
                Leading team
              </span>
            </div>
            <div className="map-actions">
              <button type="button" aria-haspopup="dialog" aria-keyshortcuts={showing3D ? "I" : undefined} onClick={() => setInventoryOpen(true)}>
                <Backpack size={16} aria-hidden="true" /> <span className="hud-detail">Inventory{inventory.keys.length + inventory.incantations.length > 0 ? ` (${inventory.keys.length + inventory.incantations.length})` : ""}</span>{showing3D && <kbd>I</kbd>}
              </button>
              <button type="button" onClick={search} aria-keyshortcuts="Enter"
                title={showing3D && prompts.length === 1 ? prompts[0].label : undefined}>
                <Sparkles size={16} /> <span className="hud-search-label">{showing3D && prompts.length
                  ? prompts.length > 1 ? "Choose" : prompts[0].action
                  : <>Search<span className="hud-detail"> nearby</span></>}</span> <kbd>Enter</kbd>
              </button>
            </div>
            </div>
            {showing3D ? <ExpeditionNotice text={notice} entityReaction={currentReaction} /> : <>
            <p className="presence-note" role="status">
              {presence.status ||
                (presence.visibility === "off"
                  ? "Player visibility is turned off."
                  : `${presence.players.length} ${presence.visibility === "team" ? "teammates" : "other players"} on this map · positions update every 3 seconds`)}
            </p>
            <div className="controls">
              <span>
                <kbd>W</kbd>
                <kbd>A</kbd>
                <kbd>S</kbd>
                <kbd>D</kbd> or arrow keys to move
              </span>
              <span>
                <kbd>Enter</kbd> search nearby
              </span>
              <span><kbd>M</kbd> messages · click the message bubble above your explorer</span>
              <span>Look for ✦ sparkles and character speech bubbles</span>
            </div>
            <div className="message" role="status">
              <span className="message-icon">✦</span>
              <div>
                <b>
                  {expeditionComplete
                    ? "Expedition complete"
                    : "A note from the expedition"}
                </b>
                <p>{notice}</p>
              </div>
            </div>
            </>}
            {error && (
              <div className="error">
                {error}{" "}
                <button
                  onClick={() =>
                    loadGame()
                      .then(() => setError(""))
                      .catch((e) => setError(e.message))
                  }
                >
                  Retry expedition
                </button>
              </div>
            )}
          </div>
          {inWorld && selfPlayer && (nearbyAllowed || chatTeam) &&
            <NearbyChat ref={chatRef} onDetails={showPlayer} key={JSON.stringify([user.username, chatTeam, config?.themeRevision,
              presence.visibility, presence.features.messaging, presence.features.everyone.messaging])}
              map={map} nearbyAllowed={nearbyAllowed} team={chatTeam} inbox={conversationInbox}
              onTeamSent={presence.refreshChat} say={presence.say} onTyping={presence.reportTyping}
              players={presence.players} self={selfPlayer} mutes={personalMutes.settings} />}
          <ExpeditionPanel immersive={showing3D} username={user.username} team={team?.name} crowned={presence.self.crowned}
            personalScore={presence.self.personalScore} teamScore={presence.self.teamScore}
            solved={solved.length} notice={notice} complete={expeditionComplete}>
            <div className="explorer">
              <span className="eyebrow">YOUR EXPLORER</span>
              <div className="explorer-info">
                <Portrait hero={chosen} />
                <div>
                  <h2>{chosen.name}</h2>
                  <p>@{user.username}</p>
                  <span className="small-pill">LEVEL 01 · EXPLORER</span>
                </div>
              </div>
              {canAdmin && config && <AdminWarp currentMap={map} username={user.username} themeRevision={config.themeRevision} onWarp={destination => {
                setPlace({ map: destination.map, pos: { ...destination.pos } });
                setPlayerTile(null);
                setActive(null);
                setTalkingTo(null);
                setChoosingInteraction(false);
                setLockedTransport(null);
              }} />}
            </div>
            <div className="score-panel">
              <Trophy size={22} />
              <span>Expedition points</span>
              <strong>{score.toLocaleString()}</strong>
              <small>Every discovery counts.</small>
            </div>
            {team && <TeamPointGifts team={team} />}
            <div className="journal">
              <div className="journal-title">
                <h2>Solved challenges</h2>
                <span>{solved.length} solved</span>
              </div>
              <p>
                Find an object. Solve its challenge.
                <br />
                Add a little magic to your journey.
              </p>
              {[...challenges, ...archivedChallenges]
                .filter(q => solved.includes(q.id))
                .map((q) => (
                  <div
                    className={
                      "journal-item " + (solved.includes(q.id) ? "found" : "")
                    }
                    key={q.id}
                  >
                    <span className="item-icon">
                      ✓
                    </span>
                    <div>
                      <b>{q.object}</b>
                      <small>
                        {q.region}
                        {q.submission?.status === "pending"
                          ? " · Awaiting review"
                          : ""}
                      </small>
                      <button className="text-button" onClick={() => openChallenge(q)}>
                        Review Solved
                      </button>
                    </div>
                    <span>
                      ✓
                    </span>
                  </div>
                ))}
            </div>
            <div className="tip">
              <Flag size={20} />
              <div>
                <b>A tip for the trail</b>
                <p>
                  Get close to a sparkle, then search. There’s no penalty for
                  trying again.
                </p>
              </div>
            </div>
          </ExpeditionPanel>
        </section>
      ) : null}
      {talkingTo && config && <EntityConversation key={talkingTo.id} entity={talkingTo} character={config.theme.characters.find(c => c.id === talkingTo.characterId)} themeRevision={config.themeRevision} map={map} pos={pos} onGameChange={applyGame} onClose={() => setTalkingTo(null)}
        onReaction={reaction=>{
          setEntityReaction({id:clientUuid(),entity:talkingTo,reaction,expiresAt:Date.now()+(reaction.matched?5000:2000)});
          if(reaction.matched){
            if(reaction.firstDiscovery || reaction.preview)playEventSound("npcEmojiUnlocked");
            // 3D public emotes connect to every visible player. This one has a single target.
            if (!showing3D) presence.sendEmote(reaction.emoji);
            setNotice(`${talkingTo.name}: ${reaction.response}`);
          }
          setTalkingTo(null);
        }} />}
      <Dialog open={choosingInteraction} onOpenChange={setChoosingInteraction}>
        <DialogContent className="entity-dialogue" aria-describedby="nearby-interaction-help">
          <DialogTitle>Search nearby</DialogTitle><p id="nearby-interaction-help">Choose what to interact with.</p>
          <div className="entity-dialogue-choices">
            {nearby.map(option => <button type="button" className="secondary-button" key={option.key}
              onClick={() => interact(option.key, true)}>{option.label}</button>)}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={scoreboardOpen} onOpenChange={setScoreboardOpen}>
        <DialogContent className="scoreboard-modal" showCloseButton={false} aria-describedby={undefined} onCloseAutoFocus={(e) => { e.preventDefault(); document.getElementById("scores-button")?.focus(); }}>
          <div className="scoreboard-modal-header"><DialogTitle>Scoreboard</DialogTitle><DialogClose className="secondary-button">Close</DialogClose></div>
          <div className="scoreboard-modal-scroll">{scoreboardOpen && <ScoresPanel allowModeSwitch={canAdmin}/>}</div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!active && !cutscene}
        onOpenChange={(v) => {
          if (!v) {
            if (inWorld && feedback && feedbackStatus === "incorrect" && active && !solved.includes(active.id))
              sendEmote(SAD_EMOTE, "self");
            setActive(null);
          }
        }}
      >
        <DialogContent className={`challenge-modal${active?.icon === "boss" ? " boss-challenge-modal" : ""}`} aria-describedby={undefined}>
          <div key={active?.id} className="challenge-modal-scroll" role="region" aria-label="Challenge details" tabIndex={0}>
            <div className="challenge-heading">
              <span className="eyebrow">{active?.icon === "boss" ? "BOSS CHALLENGE" : "CHALLENGE"}</span>
              <DialogTitle>{active?.icon === "boss" && <span className="sr-only">Boss Challenge: </span>}{active?.object}</DialogTitle>
              <div className="challenge-meta">
                <span>{active?.region}</span>
                <span>{presence.challengeSolves.find((c) => c.id === active?.id)?.count ?? active?.solveCount ?? 0} solves</span>
                <span>
                  +{active?.awardedPoints ?? active?.remainingPoints} points
                </span>
              </div>
            </div>
            {active && <ChallengeBriefing text={active.text} downloads={active.downloads} rewards={active.rewards} />}
            {active && (active.discoveryVideo || active.solveVideo) && <div className="cutscene-replays" aria-label="Replay cutscenes">
              {active.discoveryVideo && <button type="button" className="text-button" onClick={() => void playCutscene(active, "discovery", true)}>Replay discovery cutscene</button>}
              {solved.includes(active.id) && active.solveVideo && <button type="button" className="text-button" onClick={() => void playCutscene(active, "solve", true)}>Replay solve cutscene</button>}
            </div>}
            {active?.submission && (
              <section className="submission-status" aria-label="Response status">
                <b>
                  {active.submission.status === "pending"
                    ? "Awaiting admin review"
                    : `Graded: ${active.awardedPoints} points`}
                </b>
                <p>
                  {active.submission.feedback ||
                    (active.submission.status === "pending"
                      ? "Your written answer is saved. Points will appear after grading."
                      : "Your grade is saved.")}
                </p>
              </section>
            )}
            {active && <ChallengeHints hints={active.hints} locked={active.hintsLocked} busy={busy}
              completed={solved.includes(active.id)} submitted={!!active.submission} message={hintMessage}
              onUnlock={id => void unlockHint(id)} />}
            {active && solved.includes(active.id) && <SolvedAnswer key={active.id} challengeId={active.id} />}
          </div>
          <div className="challenge-modal-actions">
            <p className="reward-details">
              {active?.grading === "manual"
                ? "Written response · admin review"
                : active?.answerRules || (active?.caseSensitive
                  ? "Case-sensitive flag"
                  : "Case-insensitive flag")}
              {active && active.hintCost > 0
                ? ` · ${active.hintCost} points spent on hints`
                : ""}
            </p>
            {active && solved.includes(active.id) ? (
              <button className="primary" type="button" onClick={() => setActive(null)}>Keep exploring</button>
            ) : <form onSubmit={submit}>
              <label>
                Your answer
                {active?.grading === "manual" ? (
                  <textarea
                    aria-label="Your answer"
                    autoFocus
                    required
                    rows={7}
                    maxLength={20000}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    disabled={active.submission?.status === "graded"}
                    placeholder="Write your response here…"
                  />
                ) : (
                  <input
                    autoFocus
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    required
                    maxLength={500}
                    disabled={!!active && solved.includes(active.id)}
                    placeholder="What do you think?"
                  />
                )}
              </label>
                <button className="primary" disabled={busy}>
                  {busy
                    ? "Saving…"
                    : active?.grading === "manual"
                      ? active.submission
                        ? "Update response"
                        : "Submit for review"
                      : "Check answer"}
                </button>
            </form>}
            {feedback && (
              <p role="status" className={feedbackStatus === "success" ? "success" : "error"}>
                {feedback}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {cutscene && <ChallengeCutscene key={cutscene.playbackId} scene={cutscene} onDone={() => setCutsceneQueue(queue => queue.slice(1))} />}
      <SolveCelebrationEffects celebration={solveCelebrations.current} onDismiss={solveCelebrations.dismiss} />
      <PlayerInventory open={inventoryOpen && !cutscene} onOpenChange={setInventoryOpen} items={inventory} />
      {lockedTransport && !cutscene && <TransportUnlock key={lockedTransport.id} target={lockedTransport} items={inventory} onClose={() => setLockedTransport(null)} onUnlock={unlockRoute} />}
    </main>
  );
}

function PlayerPopup({
  tile,
  onClose,
  players,
  characters,
  adminSprite = null,
  onMessage,
  featureRevision,
  canAdmin,
  personalMutes,
  viewerUsername,
  viewerTeam,
  onEmote,
  onTeamEmojiSent,
}: {
  tile: { map: string; x: number; y: number } | null;
  onClose: () => void;
  players: NearbyPlayer[];
  characters: Character[];
  adminSprite?: string | null;
  onMessage: (id: string, mode?: "text" | "emoji") => void;
  featureRevision: number;
  canAdmin: boolean;
  personalMutes: PersonalMutes;
  viewerUsername?: string;
  viewerTeam: string | null;
  onEmote: (emoji: string) => void;
  onTeamEmojiSent: (event: SentTeamEmoji) => void;
}) {
  const [teams, setTeams] = useState<
    { id: string; label: string; score?: number; canMessage: boolean }[] | null
  >(null);
  const [error, setError] = useState("");
  const [mutes, setMutes] = useState<
    { username: string; muted: boolean; revision: number }[]
  >([]);
  const [muting, setMuting] = useState<string | null>(null);
  async function toggleMute(username: string) {
    const current = mutes.find((m) => m.username === username);
    if (!current) return;
    setMuting(username);
    setError("");
    try {
      const r = await fetch("/api/admin/mute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...current, muted: !current.muted }),
      });
      const d = (await r.json()) as {
        username: string;
        muted: boolean;
        revision: number;
        error?: string;
      };
      if (!r.ok) throw Error(d.error || "Could not mute user.");
      setMutes((ms) => ms.map((m) => (m.username === username ? d : m)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMuting(null);
    }
  }
  useEffect(() => {
    if (!tile) return;
    let live = true;
    let first = true;
    async function load(signal: AbortSignal) {
      if (!live) return;
      if(first){first=false;setTeams(null);setError("");}
      try {
        const r = await fetch("/api/team-social", {
          signal,
        });
        const d = (await r.json()) as {
          error?: string;
          teams: {
            id: string;
            label: string;
            score?: number;
            canMessage: boolean;
          }[];
        };
        if (!r.ok) throw Error(d.error || "Could not load team details.");
        if (live && !signal.aborted) {
          setTeams(d.teams);
          if (canAdmin) {
            const response = await fetch("/api/admin/mute", {
              signal,
            });
            const muted = (await response.json()) as { users: typeof mutes };
            if (response.ok && live && !signal.aborted) setMutes(muted.users);
          }
          setError("");
        }
      } catch (e) {
        if (live && !signal.aborted) {
          setTeams(null);
          setError((e as Error).message);
        }
        throw e;
      }
    }
    const poller = startPolling(load, {interval:5000});
    return () => {
      live = false;
      poller.stop();
    };
  }, [tile, featureRevision, canAdmin]);
  return (
    <Dialog
      open={!!tile}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="player-dialog">
        <DialogTitle>Players at this location</DialogTitle>
        <p className="player-popup-note">
          {players.length} {players.length === 1 ? "player" : "players"} · Tile{" "}
          {tile?.x}, {tile?.y}
        </p>
        {error && <p role="alert">{error}</p>}
        {players.some(player => player.username === viewerUsername) && <PlayerEmotePicker onSelect={onEmote} />}
        <PersonalMuteControls controls={personalMutes} />
        <div className="player-card-list">
          {players.filter(p => p.username !== viewerUsername).map((p) => {
            const t = teams?.find(
              (t) => t.id === (p.role === "admin" ? "instructors" : p.team),
            );
            const character =
              p.role === "admin"
                ? administratorAppearance(adminSprite)
                : characters.find((c) => c.id === p.hero);
            return (
              <article className="player-card" key={p.username}>
                {character && <Portrait hero={character} />}
                <div>
                  <strong>{p.username}</strong>
                  {p.role === "admin" && (
                    <small className="admin-player-label">Administrator</small>
                  )}
                  <p>
                    Team:{" "}
                    {p.team
                      ? t?.label || (teams ? "Unavailable" : "Loading…")
                      : "No team"}
                  </p>
                  {p.team && (
                    <p>
                      Team score:{" "}
                      {t?.score !== undefined
                        ? t.score
                        : teams
                          ? "Hidden by admin"
                          : "Loading…"}
                    </p>
                  )}
                  {t?.canMessage && (
                    <button
                      type="button"
                      className="player-message"
                      onClick={() => onMessage(t.id, "text")}
                    >
                      {p.role === "admin"
                        ? "Message instructors"
                        : "Send message to team"}
                    </button>
                  )}
                  {canAdmin && mutes.some((m) => m.username === p.username) && (
                    <button
                      type="button"
                      className="player-message"
                      disabled={muting !== null}
                      onClick={() => void toggleMute(p.username)}
                    >
                      {muting === p.username
                        ? "Saving…"
                        : mutes.find((m) => m.username === p.username)?.muted
                          ? "Unmute user globally"
                          : "Mute user globally"}
                    </button>
                  )}
                  {p.username !== viewerUsername && p.role !== "admin" && !(viewerTeam && p.team === viewerTeam) && (
                    <PersonalMuteButton controls={personalMutes} username={p.username} />
                  )}
                </div>
                {t?.canMessage && p.role !== "admin" && p.team && (canAdmin || (viewerTeam && p.team !== viewerTeam)) && (
                  <TeamEmojiPicker team={t} username={p.username} onSent={onTeamEmojiSent} />
                )}
              </article>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
