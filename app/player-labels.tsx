"use client";

import { Crown, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { TYPING_TTL_MS } from "@/lib/nearby-chat.mjs";
import { placePlayerLabels } from "@/lib/player-labels.mjs";
import { chatLinks, entityAnchor, projectedChatPath } from "@/lib/chat-links.mjs";
import { isPlayerEmote } from "@/lib/player-emotes.mjs";
import { PlayerEmoteBubble, type PlayerEmote } from "./player-emotes";
import { EntityReactionAnimation, type ActiveEntityReaction } from "./entity-emoji-effects";
import type { TeamEmojiEvent } from "./team-emoji-effects";
import type { ChatDelivery, NearbyPlayer } from "./use-player-presence";
import { useEffect, useId, useState, type ReactNode, type Ref } from "react";

type Anchors = Map<string, { x: number; y: number; chestY: number; distance: number }>;

// Player content is React-owned. The renderer only moves existing tags,
// keeping camera motion and interpolation out of the React render cycle.
export function positionPlayerLabels(layer: HTMLDivElement | null, anchors: Anchors) {
  if (!layer?.childElementCount) return;
  const width = layer.clientWidth, height = layer.clientHeight;
  for (const route of layer.querySelectorAll<SVGGElement>(".chat-route")) {
    const { from, to, lane } = route.dataset;
    const path = projectedChatPath(anchors.get(from!), anchors.get(to!), width, height, Number(lane), to?.startsWith("npc:"));
    route.style.visibility = path ? "visible" : "hidden";
    const line = route.querySelector("path")!;
    if (!path || line.getAttribute("d") === path) continue;
    line.setAttribute("d", path);
    route.querySelector("text")!.style.offsetPath = `path("${path}")`;
  }
  const tags = Array.from(layer.querySelectorAll<HTMLElement>(".player-tag"));
  const labels = tags.flatMap(tag => {
    const username = tag.dataset.anchor!;
    const point = anchors.get(username);
    return point ? [{
      username, x: point.x * width, y: point.y * height, distance: point.distance,
      width: tag.offsetWidth, height: tag.offsetHeight, speaking: !!tag.querySelector(".player-speech"),
    }] : [];
  });
  const positions = new Map(placePlayerLabels(labels, width).map(p => [p.username, p]));
  for (const tag of tags) {
    const anchor = tag.dataset.anchor!;
    const position = positions.get(anchor);
    tag.style.visibility = position ? "visible" : "hidden";
    if (!position) continue;
    tag.style.transform = `translate3d(${Math.round(position.left)}px, ${Math.round(position.bottom)}px, 0) translateY(-100%)`;
    // A prompt clamped to the screen edge should still point at its object.
    if (anchor.startsWith("interaction:")) {
      const offset = anchors.get(anchor)!.x * width - position.left;
      tag.style.setProperty("--pointer-x", Math.round(offset) + "px");
    }
  }
}

// Expire independently of network updates, including during a stalled poll.
function SpeechBubble({ player }: { player: NearbyPlayer }) {
  const [expired, setExpired] = useState(false);
  const speech = player.speech;
  useEffect(() => {
    if (!speech) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, speech.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [speech]);
  if (!speech || expired) return null;
  return <span className="player-speech" role="status" dir="auto"
    aria-label={`${player.username} says ${speech.text}`}>{speech.text}</span>;
}

function TypingBubble({ username, heartbeat }: { username: string; heartbeat?: number }) {
  // Local input handles its own idle timeout. Remote dots must also disappear
  // if the connection stalls before the next presence update.
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (!heartbeat) return;
    const timer = setTimeout(() => setExpired(heartbeat), TYPING_TTL_MS);
    return () => clearTimeout(timer);
  }, [heartbeat]);
  if (heartbeat && expired === heartbeat) return null;
  return <span className="player-typing" role="status" aria-label={`${username} is typing`}>
    <i /><i /><i />
  </span>;
}

type Route = { key: string; from: string; to: string; lane: number; emoji?: string; expiresAt: number };

function ChatRoute({ route }: { route: Route }) {
  const arrow = useId();
  const toEntity = route.to.startsWith("npc:");
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, route.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [route.expiresAt]);
  if (expired) return null;
  return <g className={`chat-route ${route.from ? "incoming" : "outgoing"}`}
    data-from={route.from} data-to={route.to} data-lane={route.lane}>
    {toEntity && <marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <polygon points="0,0 10,5 0,10" fill="currentColor" />
    </marker>}
    <path markerEnd={toEntity ? `url(#${arrow})` : undefined} />
    <text textAnchor="middle" dominantBaseline="central">{route.emoji || "✉"}</text>
  </g>;
}

export function PlayerLabels({ children, ref, players, self, events, links = [], entityReaction, onPlayer }: {
  entityReaction: ActiveEntityReaction | null;
  children?: ReactNode;
  ref: Ref<HTMLDivElement>;
  players: NearbyPlayer[];
  self?: NearbyPlayer;
  events: TeamEmojiEvent[];
  links?: ChatDelivery[];
  onPlayer: (player: NearbyPlayer) => void;
}) {
  // Directed messages are already filtered for this viewer. Never publish
  // them through presence or create a marker for an unseen sender.
  const messages = new Map<string, PlayerEmote>();
  for (const event of events) messages.set(event.sender, event);
  function bubble(player: NearbyPlayer) {
    const message = messages.get(player.username);
    const reaction = isPlayerEmote(player.emote?.emoji) ? player.emote : undefined;
    const emote = message && (!reaction || message.expiresAt > reaction.expiresAt) ? message : reaction;
    if (!emote && !player.speech && !player.typingAt) return null;
    return <>
      {player.typingAt && <TypingBubble username={player.username} heartbeat={player === self ? undefined : player.typingAt} />}
      {player.speech && <SpeechBubble key={player.speech.id} player={player} />}
      {emote && <PlayerEmoteBubble key={emote.expiresAt} username={player.username} emote={emote} />}
    </>;
  }
  if (self && entityReaction?.reaction.matched)
    messages.set(self.username, { emoji: entityReaction.reaction.emoji, expiresAt: entityReaction.expiresAt });
  const own = self && bubble(self);
  const routes: Route[] = chatLinks(players, self, [...events, ...links], entityReaction);
  return <div className="player-labels" ref={ref} role="group" aria-label="Players and interactions in view">
    {children}
    {routes.length > 0 && <svg className="chat-routes" aria-hidden="true">
      {routes.map(route => <ChatRoute key={route.key} route={route} />)}
    </svg>}
    {entityReaction && <div className="player-tag entity-response" key={entityReaction.id}
      data-anchor={entityAnchor(entityReaction.entity.id)}>
      <PlayerEmoteBubble username={entityReaction.entity.name}
        emote={{ emoji: entityReaction.reaction.emoji, expiresAt: entityReaction.expiresAt }} />
      <EntityReactionAnimation effect={entityReaction.reaction.effect} />
    </div>}
    {own && <div className="player-tag" data-anchor="">{own}</div>}
    {players.map(player => {
      const admin = player.role === "admin";
      const kind = admin ? "instructor" : player.teammate ? "teammate" : "other";
      const Icon = admin ? ShieldCheck : player.teammate ? UsersRound : UserRound;
      const role = admin ? "Instructor" : player.teammate ? "Teammate" : "Other team";
      const detail = [player.username, role, player.teamName, player.crowned && "Leading team"]
        .filter(Boolean).join(" · ");
      return <div className="player-tag" key={player.username} data-anchor={player.username}>
        {bubble(player)}
        <button type="button" data-username={player.username}
          className={`player-label ${kind}${player.crowned ? " leading" : ""}`}
          aria-label={`${player.chatId ? "Private message" : "View player"} ${detail}`} aria-haspopup="dialog"
          title={player.chatId ? `Private message · ${detail}` : detail} onClick={() => onPlayer(player)}>
          <Icon size={17} aria-hidden="true" />
          <span>
            <b>{player.username}</b>
            <small>{kind === "other" && player.teamName ? player.teamName : role}</small>
          </span>
          {player.crowned && <Crown className="leader-crown" size={17} aria-hidden="true" />}
        </button>
      </div>;
    })}
  </div>;
}
