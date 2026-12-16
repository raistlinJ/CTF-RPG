"use client";

import { Crown, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { placePlayerLabels } from "@/lib/player-labels.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { Ref } from "react";

type Anchors = Map<string, { x: number; y: number; distance: number }>;

// Player content is React-owned. The renderer only moves existing buttons,
// keeping camera motion and interpolation out of the React render cycle.
export function positionPlayerLabels(layer: HTMLDivElement | null, anchors: Anchors) {
  if (!layer) return;
  const width = layer.clientWidth, height = layer.clientHeight;
  const buttons = Array.from(layer.querySelectorAll("button"));
  const labels = buttons.flatMap(button => {
    const username = button.dataset.username!;
    const point = anchors.get(username);
    return point ? [{
      username, x: point.x * width, y: point.y * height, distance: point.distance,
      width: button.offsetWidth, height: button.offsetHeight,
    }] : [];
  });
  const positions = new Map(placePlayerLabels(labels, width).map(p => [p.username, p]));
  for (const button of buttons) {
    const position = positions.get(button.dataset.username!);
    button.style.visibility = position ? "visible" : "hidden";
    if (position) button.style.transform =
      `translate3d(${Math.round(position.left)}px, ${Math.round(position.top)}px, 0)`;
  }
}

export function PlayerLabels({ ref, players, onPlayer }: {
  ref: Ref<HTMLDivElement>;
  players: NearbyPlayer[];
  onPlayer: (player: NearbyPlayer) => void;
}) {
  return <div className="player-labels" ref={ref} role="group" aria-label="Players in view">
    {players.map(player => {
      const admin = player.role === "admin";
      const kind = admin ? "instructor" : player.teammate ? "teammate" : "other";
      const Icon = admin ? ShieldCheck : player.teammate ? UsersRound : UserRound;
      const role = admin ? "Instructor" : player.teammate ? "Teammate" : "Other team";
      const detail = [player.username, role, player.teamName, player.crowned && "Leading team"]
        .filter(Boolean).join(" · ");
      return <button type="button" key={player.username} data-username={player.username}
        className={`player-label ${kind}${player.crowned ? " leading" : ""}`}
        aria-label={`View player ${detail}`} aria-haspopup="dialog"
        title={detail} onClick={() => onPlayer(player)}>
        <Icon size={17} aria-hidden="true" />
        <span>
          <b>{player.username}</b>
          <small>{kind === "other" && player.teamName ? player.teamName : role}</small>
        </span>
        {player.crowned && <Crown className="leader-crown" size={17} aria-hidden="true" />}
      </button>;
    })}
  </div>;
}
