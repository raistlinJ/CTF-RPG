"use client";
import { receiveSpeech } from "@/lib/nearby-chat.mjs";
import { startPolling } from "@/lib/adaptive-poll.mjs";
import type { TeamFeatures } from "./team-panel";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { emptyMessageInbox, receiveMessages, readMessages } from "@/lib/message-inbox.mjs";
import { DANCE_EMOTE, EMOTE_DURATION_MS, emoteDuration, isPlayerEmote, isPresenceEmote, presenceEmote } from "@/lib/player-emotes.mjs";
import { EMOJI_COMBO_DURATION_MS, EMOJI_COMBO_WINDOW_MS } from "@/lib/emoji-combos.mjs";
import type { EmojiComboEffect } from "./emoji-combo-effects";
import type { PlayerEmote } from "./player-emotes";
import type { SentTeamEmoji, TeamEmojiEvent } from "./team-emoji-effects";
export type ChallengeSolve = { id: string; map: string; x: number; y: number; count: number };
export type SolveShine = ChallengeSolve & { key: string };
type TimedSpeech = { id: number; text: string; remainingMs: number };
type PlayerSpeech = { id: number; text: string; expiresAt: number; targets?: string[] };
type Delivery = {
  id: string; sender: string; outgoing: boolean; emoji?: string;
} & ({ toUser: string; toTeam?: never } | { toUser?: string; toTeam: { id: string } });
export type ChatDelivery = Delivery & { expiresAt: number };
type TimedEmote = { emoji: string; remainingMs: number };
type SelfPresence = {
  teammate: boolean;
  crowned: boolean;
  personalScore?: number;
  teamScore?: number;
};
export type NearbyPlayer = {
  chatId?: string;
  username: string;
  hero: string;
  role: "admin" | "student";
  x: number;
  y: number;
  offsetX?: number;
  offsetY?: number;
  teammate: boolean;
  team: string | null;
  teamName?: string;
  crowned: boolean;
  emote?: PlayerEmote;
  speech?: PlayerSpeech;
  typingAt?: number;
};
export function usePlayerPresence(
  username: string | undefined,
  enabled: boolean,
  map: string,
  pos: { x: number; y: number },
  themeRevision: number | undefined,
  immersive = false,
  readMessagesAt = 0,
  onEmojiCombo?: (kind: EmojiComboEffect["kind"]) => void,
) {
  const comboListener = useRef(onEmojiCombo);
  useEffect(() => { comboListener.current = onEmojiCombo; }, [onEmojiCombo]);
  const [spoken, setSpoken] = useState<{ username: string; map: string; speech: PlayerSpeech }>();
  async function say(text: string) {
    if (!username || !enabled || !immersive || themeRevision === undefined) return "Chat is unavailable.";
    try {
      const response = await fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ map, themeRevision, say: text }),
      });
      const result = await response.json() as { speech?: TimedSpeech; targets?: string[]; error?: string };
      if (!response.ok) return result.error || "Could not send. Try again.";
      const speech = receiveSpeech(undefined, result.speech, Date.now());
      if (speech) setSpoken({ username, map, speech: { ...speech, targets: result.targets } });
    } catch {
      return "Connection lost. Try again.";
    }
  }
  useEffect(() => {
    if (!spoken) return;
    const timer = setTimeout(() => setSpoken(undefined), Math.max(0, spoken.speech.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [spoken]);
  const [selfEmote, setSelfEmote] = useState<(PlayerEmote & { username: string }) | undefined>();
  const pendingEmote = useRef<PlayerEmote | null>(null);
  const refreshPresence = useRef<(() => void) | null>(null);
  const sendMovement = useRef<(() => void) | null>(null);
  const typing = useRef(false);
  const [selfTypingAt, setSelfTypingAt] = useState<number>();
  const reportTyping = useCallback((active: boolean) => {
    if (typing.current === active) return;
    typing.current = active;
    setSelfTypingAt(active ? Date.now() : undefined);
    sendMovement.current?.();
  }, []);
  useEffect(() => { refreshPresence.current?.(); }, [map, immersive]);
  const precise = useRef<{ tile: typeof pos; offsetX: number; offsetY: number } | null>(null);
  function reportPosition(tile: typeof pos, x: number, y: number) {
    const offset = (v: number) => Math.max(-499, Math.min(499, Math.round(v * 1000)));
    precise.current = { tile, offsetX: offset(x - tile.x), offsetY: offset(y - tile.y) };
    sendMovement.current?.();
  }
  const seenTeamEmojis = useRef(new Map<string, number>());
  const seenCombos = useRef(new Map<string, number>());
  const [teamEmojiState, setTeamEmojiState] = useState<{ username?: string; events: TeamEmojiEvent[]; combos: EmojiComboEffect[] }>({ events: [], combos: [] });
  function sentTeamEmoji(event: SentTeamEmoji) {
    if (!username || !enabled || !isPlayerEmote(event.emoji)) return;
    const now = Date.now();
    seenTeamEmojis.current.set(event.id, now + EMOTE_DURATION_MS * 2);
    const outgoing = { ...event, sender: username, fromTeam: null, outgoing: true, expiresAt: now + EMOTE_DURATION_MS };
    setTeamEmojiState(previous => ({ username, events: [...(previous.username === username ? previous.events.filter(old => old.id !== event.id) : []), outgoing], combos: previous.username === username ? previous.combos : [] }));
    refreshPresence.current?.();
  }
  useEffect(() => {
    const active = [...teamEmojiState.events, ...teamEmojiState.combos];
    if (!active.length) return;
    const nextExpiry = Math.min(...active.map(event => event.expiresAt));
    const timer = setTimeout(() => setTeamEmojiState(previous => ({ ...previous, events: previous.events.filter(event => event.expiresAt > Date.now()), combos: previous.combos.filter(combo => combo.expiresAt > Date.now()) })), Math.max(0, nextExpiry - Date.now()));
    return () => clearTimeout(timer);
  }, [teamEmojiState]);
  const sendEmote = useCallback((emoji: string, audience: "all" | "others" | "self" = "all") => {
    if (!username || !enabled || themeRevision === undefined || !isPresenceEmote(emoji)) return;
    const emote = { emoji, expiresAt: Date.now() + emoteDuration(emoji) };
    if (audience !== "others") setSelfEmote({ ...emote, username });
    if (audience !== "self") {
      pendingEmote.current = emote;
      refreshPresence.current?.();
    }
  }, [username, enabled, themeRevision]);
  useEffect(() => {
    if (!selfEmote) return;
    const timer = setTimeout(() => setSelfEmote(undefined), Math.max(0, selfEmote.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [selfEmote]);
  const [notifications, setNotifications] = useState<{unread:number;latestAt:number;historyVersion?:string}|null>(null);
  const [gameRevision, setGameRevision] = useState<string>();
  const [challengeSolves, setChallengeSolves] = useState<ChallengeSolve[]>([]);
  const [solveShines, setSolveShines] = useState<SolveShine[]>([]);
  const [inbox, setInbox] = useState(emptyMessageInbox);
  const [scoreboard, setScoreboard] = useState<{
    visibility: "admins" | "all";
    mode: string;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<{
      map: string;
      players: NearbyPlayer[];
      links?: ChatDelivery[];
    }>({ map, players: [] }),
    [self, setSelf] = useState<SelfPresence>({ teammate: false, crowned: false }),
    [visibility, setVisibility] = useState("team"),
    [features, setFeatures] = useState<TeamFeatures>({
      names: true,
      scores: true,
      messaging: true,
      everyone: { names: true, scores: true, messaging: true },
      revision: 0,
    }),
    [latestMessageAt, setLatestMessageAt] = useState(0),
    [status, setStatus] = useState("");
  const current = useRef({ map, pos, themeRevision, readMessagesAt, immersive });
  useLayoutEffect(() => {
    current.current = { map, pos, themeRevision, readMessagesAt, immersive };
    if (!immersive) precise.current = null;
  }, [map, pos, themeRevision, readMessagesAt, immersive]);
  useEffect(() => { setInbox(state => readMessages(state, readMessagesAt)); }, [readMessagesAt]);
  useEffect(() => {
    pendingEmote.current = null;
    seenTeamEmojis.current.clear();
    seenCombos.current.clear();
    setSnapshot({ map: current.current.map, players: [] });
    setStatus("");
    setSelf({ teammate: false, crowned: false });
    setInbox(emptyMessageInbox());
    setLatestMessageAt(0);
    setNotifications(null);
    if (!username || !enabled || themeRevision === undefined) return;
    let previousSolves: Map<string, number> | undefined;
    let shineTimer: ReturnType<typeof setTimeout> | undefined;
    setSolveShines([]);
    setChallengeSolves([]);
    let live = true;
    let roster: NearbyPlayer[] = [];
    let links: ChatDelivery[] = [];
    let fullAt = 0, lastRequest = 0, activeUntil = 0;
    let movementTimer: ReturnType<typeof setTimeout> | undefined;
    let hiddenPlayers = false, reconnecting = false;
    function leave() {
      fullAt = 0;
      clearTimeout(movementTimer);
      void fetch("/api/presence", { method: "DELETE", keepalive: true }).catch(
        () => {},
      );
    }
    async function update(signal: AbortSignal) {
      clearTimeout(movementTimer);
      lastRequest = performance.now();
      const sent = current.current;
      const offset = precise.current?.tile === sent.pos ? precise.current : null;
      const motionOnly = sent.immersive && lastRequest < fullAt && !pendingEmote.current;
      const emote = pendingEmote.current;
      const r = await fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(sent.immersive && { nearbyChat: true, typing: typing.current }),
          ...(motionOnly ? { motionOnly: true } : sent.immersive && { playerLabels: true }),
          ...(sent.immersive && offset && { offsetX: offset.offsetX, offsetY: offset.offsetY }),
          map: sent.map,
          x: sent.pos.x,
          y: sent.pos.y,
          themeRevision: sent.themeRevision,
          ...(emote && emote.expiresAt > Date.now() ? { emote: emote.emoji } : {}),
        }),
        signal,
      });
      const d = (await r.json()) as {
        positions?: (Pick<NearbyPlayer, "username" | "x" | "y" | "offsetX" | "offsetY" | "typingAt"> & {
          danceMs?: number; danceEmoji?: string; emote?: TimedEmote; speech?: TimedSpeech;
        })[];
        themeRevision?: number;
        gameRevision: string;
        challengeSolves: ChallengeSolve[];
        players: (Omit<NearbyPlayer, "emote" | "speech"> & { emote?: TimedEmote; speech?: TimedSpeech })[];
        chatLinks?: (Delivery & { remainingMs: number })[];
        teamEmojis?: (Omit<TeamEmojiEvent, "expiresAt"> & { remainingMs: number })[];
        emojiCombos?: (Omit<EmojiComboEffect, "expiresAt"> & { remainingMs: number })[];
        visibility: string;
        truncated: boolean;
        teamFeatures: TeamFeatures;
        latestMessageAt: number;
        receivedCount: number;
        notifications: {unread:number;latestAt:number;historyVersion?:string};
        scoreboard: { visibility: "admins" | "all"; mode: string };
        self: SelfPresence;
      };
      if (r.status === 409 && d.themeRevision !== undefined && d.themeRevision !== sent.themeRevision) { window.location.reload(); return; }
      if (!r.ok) throw Error();
      if (pendingEmote.current === emote) pendingEmote.current = null;
      if (live && !signal.aborted && !document.hidden && current.current.map === sent.map) {
        reconnecting = false;
        const receivedAt = Date.now();
        if (d.positions) {
          // Never invent metadata for newcomers. Remove departed players immediately
          // and request a full roster when someone joins.
          const positions = new Map(d.positions.map(p => [p.username, p]));
          let moved = false, typingChanged = false, checkProgress = false;
          const updated = roster.flatMap(p => {
            const target = positions.get(p.username);
            if (!target) return [];
            const { danceMs, danceEmoji = DANCE_EMOTE, emote: reaction, speech: incoming, ...location } = target;
            const speech = receiveSpeech(p.speech, incoming, receivedAt);
            const emote = presenceEmote(p.emote,
              danceMs ? { emoji: danceEmoji, remainingMs: danceMs } : reaction, receivedAt);
            // A nearby spin may signal a new shared solve.
            if (p.teammate && emote?.emoji === DANCE_EMOTE && p.emote?.emoji !== DANCE_EMOTE)
              checkProgress = true;
            if (speech === p.speech && emote === p.emote && p.x === target.x && p.y === target.y &&
                p.offsetX === target.offsetX && p.offsetY === target.offsetY) {
              if (p.typingAt === target.typingAt) return [p];
              typingChanged = true;
              return [{ ...p, typingAt: target.typingAt }];
            }
            moved = true;
            return [{ ...p, ...location, offsetX: target.offsetX, offsetY: target.offsetY,
              typingAt: target.typingAt, emote, speech }];
          });
          // A typing heartbeat alone should not accelerate movement polling.
          if (moved || typingChanged || updated.length !== roster.length) {
            if (moved || updated.length !== roster.length) activeUntil = performance.now() + 1400;
            roster = updated;
            setSnapshot({ map: sent.map, players: roster, links });
          }
          if (checkProgress || positions.size !== updated.length) refreshPresence.current?.();
          return;
        }
        fullAt = performance.now() + 3000;
        hiddenPlayers = d.visibility === "off";
        const counts = d.challengeSolves || [];
        setChallengeSolves(counts);
        setGameRevision(d.gameRevision);
        const fresh = counts.filter((c) => previousSolves && previousSolves.has(c.id) && c.count > previousSolves.get(c.id)! && c.map === sent.map);
        previousSolves = new Map(counts.map((c) => [c.id, c.count]));
        if (fresh.length) {
          setSolveShines((old) => [...old, ...fresh.map((c) => ({ ...c, key: `${c.id}:${c.count}` }))]);
          clearTimeout(shineTimer);
          shineTimer = setTimeout(() => { if (live) setSolveShines([]); }, 3000);
        }
        for (const [id, expiry] of seenTeamEmojis.current) {
          if (expiry <= receivedAt) seenTeamEmojis.current.delete(id);
        }
        const freshEmojis = (d.teamEmojis || []).filter(event => isPlayerEmote(event.emoji) && event.remainingMs > 0 && !seenTeamEmojis.current.has(event.id)).map(event => {
          seenTeamEmojis.current.set(event.id, receivedAt + EMOTE_DURATION_MS * 2);
          return { ...event, expiresAt: receivedAt + EMOTE_DURATION_MS };
        });
        for (const [id, expiry] of seenCombos.current) if (expiry <= receivedAt) seenCombos.current.delete(id);
        const freshCombos = (d.emojiCombos || []).filter(combo => (combo.kind === "high-five" || combo.kind === "fireworks") && combo.remainingMs > 0 && !seenCombos.current.has(combo.id)).map(combo => {
          seenCombos.current.set(combo.id, receivedAt + EMOJI_COMBO_WINDOW_MS + EMOJI_COMBO_DURATION_MS);
          return { ...combo, expiresAt: receivedAt + Math.min(EMOJI_COMBO_DURATION_MS, combo.remainingMs) };
        });
        if (freshEmojis.length || freshCombos.length) setTeamEmojiState(previous => ({ username, events: [...(previous.username === username ? previous.events : []), ...freshEmojis], combos: [...(previous.username === username ? previous.combos : []), ...freshCombos] }));
        for (const combo of freshCombos) comboListener.current?.(combo.kind);
        const prior = new Map(roster.map(player => [player.username, player]));
        roster = d.players.map(player => ({
          ...player,
          emote: presenceEmote(prior.get(player.username)?.emote, player.emote, receivedAt),
          speech: receiveSpeech(prior.get(player.username)?.speech, player.speech, receivedAt),
        }));
        links = (d.chatLinks ?? []).map(({ remainingMs, ...link }) => ({
          ...link, expiresAt: receivedAt + remainingMs,
        }));
        setSnapshot({ map: sent.map, players: roster, links });
        setVisibility(d.visibility);
        setSelf(d.self);
        setFeatures(d.teamFeatures);
        setLatestMessageAt(d.latestMessageAt);
        setNotifications(d.notifications);
        setScoreboard(d.scoreboard);
        setInbox(state => receiveMessages(state, d, current.current.readMessagesAt));
        setStatus(
          d.truncated ? "Showing the 100 most recently active players." : "",
        );
      }
    }
    const poller = startPolling(update, {
      interval: 3000,
      nextInterval: () => {
        if (!current.current.immersive || hiddenPlayers) return 3000;
        const now = performance.now();
        const delay = now < activeUntil ? 85 : roster.length ? 220 : 850;
        return Math.min(delay, Math.max(0, fullAt - now));
      },
      onHidden: leave,
      onError: () => {
        if (live && !document.hidden) {
          reconnecting = true;
          fullAt = 0;
          setSnapshot({ map: current.current.map, players: [] });
          setSelf(previous => ({ ...previous, crowned: false }));
          setStatus("Player visibility is reconnecting…");
        }
      },
    });
    refreshPresence.current = () => {
      fullAt = 0;
      poller.refresh();
    };
    sendMovement.current = () => {
      if (hiddenPlayers || reconnecting) return;
      const now = performance.now();
      activeUntil = now + 1400;
      // Coalesce rapid key changes. The poller serializes requests even on slow links.
      clearTimeout(movementTimer);
      movementTimer = setTimeout(poller.refresh, Math.max(0, lastRequest + 70 - now));
    };
    window.addEventListener("pagehide", leave);
    return () => {
      live = false;
      refreshPresence.current = null;
      sendMovement.current = null;
      clearTimeout(movementTimer);
      poller.stop();
      clearTimeout(shineTimer);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [username, enabled, themeRevision]);
  return {
    reportPosition,
    refreshChat: () => refreshPresence.current?.(),
    chatLinks: immersive && snapshot.map === map ? snapshot.links : undefined,
    reportTyping,
    selfTypingAt,
    say,
    selfSpeech: immersive && spoken?.username === username && spoken?.map === map ? spoken.speech : undefined,
    emojiCombos: enabled && teamEmojiState.username === username ? teamEmojiState.combos : [],
    teamEmojis: enabled && teamEmojiState.username === username ? teamEmojiState.events : [],
    sentTeamEmoji,
    selfEmote: enabled && selfEmote?.username === username ? selfEmote : undefined,
    sendEmote,
    polling: !!username && enabled && themeRevision !== undefined,
    notifications,
    players: snapshot.map === map ? snapshot.players : [],
    visibility,
    self,
    features,
    latestMessageAt,
    messageCount: inbox.latestMessageAt <= readMessagesAt ? 0 : inbox.unreadCount,
    challengeSolves,
    gameRevision,
    solveShines: solveShines.filter((c) => c.map === map),
    scoreboard,
    status,
  };
}
