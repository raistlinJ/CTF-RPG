"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, Crown, Flag, Maximize, Minimize, Smile, Trophy, UsersRound } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PLAYER_EMOTES } from "@/lib/player-emotes.mjs";
import type { ActiveEntityReaction } from "./entity-emoji-effects";
import { PlayerEmotePicker } from "./player-emotes";
import "./immersive-hud.css";

export function ReactionPicker({ open, setOpen, onSelect, selected }: {
  open: boolean; setOpen: (open: boolean) => void; onSelect: (emoji: string) => void; selected?: string;
}) {
  function react(emoji: string) {
    onSelect(emoji);
    setOpen(false);
  }
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger type="button" className="hud-reactions" aria-label="Emoji reactions"
      aria-keyshortcuts="R" title="Emoji reactions (R)">
      <Smile aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent className="reaction-popover" aria-label="Emoji reactions" sideOffset={12}
      collisionPadding={10}
      onCloseAutoFocus={event => {
        event.preventDefault();
        document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus({ preventScroll: true });
      }}
      onKeyDown={event => {
        if (event.repeat || event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
        const choice = PLAYER_EMOTES[Number(event.key) - 1];
        if (choice) {
          event.preventDefault();
          react(choice.emoji);
        }
      }}>
      <div className="reaction-heading"><strong>React</strong><span>Above your head · 5s</span></div>
      <PlayerEmotePicker description="" onSelect={react} selected={selected} shortcuts />
    </PopoverContent>
  </Popover>;
}

// Fullscreen the document so portals (inventory, challenges, chat) remain visible.
export function FullscreenToggle() {
  const [available, setAvailable] = useState(() => !!document.fullscreenEnabled);
  const [active, setActive] = useState(() => document.fullscreenElement === document.documentElement);
  const owned = useRef(false);
  useEffect(() => {
    function sync() {
      const fullscreen = document.fullscreenElement === document.documentElement;
      if (!fullscreen) owned.current = false;
      setActive(fullscreen);
    }
    document.addEventListener("fullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      if (owned.current && document.fullscreenElement === document.documentElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);
  if (!available) return null;
  const label = active ? "Exit fullscreen" : "Enter fullscreen";
  return <button type="button" aria-label={label} title={label} onClick={async () => {
    try {
      if (active) await document.exitFullscreen();
      else {
        owned.current = true;
        await document.documentElement.requestFullscreen();
      }
    } catch {
      owned.current = false;
      setAvailable(false);
    }
    document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus();
  }}>{active ? <Minimize /> : <Maximize />}</button>;
}

export function ExpeditionPanel({ immersive, children, personalScore, teamScore, solved, username, team, crowned, notice, complete }: {
  immersive: boolean; children: ReactNode; personalScore?: number; teamScore?: number; solved: number;
  username: string; team?: string; crowned: boolean; notice: string; complete: boolean;
}) {
  if (!immersive) return <aside>{children}</aside>;
  return <Dialog>
    <DialogTrigger className="hud-profile" aria-label="Open expedition journal" aria-describedby="hud-points hud-solved" title="Expedition journal">
      <BookOpen className="hud-book" size={21}/>
      <span><b>@{username}</b><small>{team || "Administrator"}</small></span>
      {crowned && <span className="hud-leader"><Crown size={14} aria-hidden="true" /><span className="hud-detail">Leading team</span></span>}
      <span className="hud-stats" id="hud-points">
        <b title="Points from challenges you solved"><Trophy size={14}/><span className="hud-detail">You</span> <span>{personalScore?.toLocaleString() ?? "…"}<span className="hud-detail"> pts</span></span></b>
        {teamScore !== undefined && (
          <b className="hud-team-score" title="Team total including bonuses and hint costs">
            <UsersRound size={14}/><span className="hud-detail">Team</span> <span>{teamScore.toLocaleString()}<span className="hud-detail"> pts</span></span>
          </b>
        )}
      </span>
      <span className="hud-solved" id="hud-solved">
        <b><Flag size={13}/> {solved}</b>
        <small>solved</small>
      </span>
    </DialogTrigger>
    <DialogContent className="hud-journal" aria-describedby={undefined}
      onCloseAutoFocus={event => {
        event.preventDefault();
        document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus();
      }}>
        <DialogTitle>{complete ? "Expedition complete" : "Expedition journal"}</DialogTitle>
        {team && <p>{team} · {teamScore?.toLocaleString() ?? "…"} team points</p>}
        {crowned && <p>Your team is leading.</p>}
        <p>{notice}</p>
        <p>Drag the joystick farther to speed up and reach a run. On a keyboard, move with WASD or the arrow keys and hold Shift to run. The highlighted square shows where you can interact. Drag to look around and scroll to zoom. Press Enter to search, I for inventory, M for messages or B to dance. Toggle the minimap with N or its map button. North is up, and the arrow points where you’re looking. The ring marks spawn. Mint doors are open and gold doors are locked. Press R or click your character to react. Select another player to interact.</p>
        <aside>{children}</aside>
    </DialogContent>
  </Dialog>;
}

export function ExpeditionNotice({ text, entityReaction }: { text: string; entityReaction: ActiveEntityReaction | null }) {
  const [visible, setVisible] = useState(false);
  const previous = useRef(text);
  useEffect(() => {
    if (previous.current === text) return;
    previous.current = text;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 4800);
    return () => clearTimeout(timer);
  }, [text]);
  if (entityReaction?.reaction.matched) {
    const { entity, reaction } = entityReaction;
    return <p key={entityReaction.id} className="hud-notice entity-reply" role="status">
      {reaction.firstDiscovery ? <strong>✦ Secret discovered!</strong> : reaction.repeated && <strong>Already discovered</strong>}
      {entity.name}: {reaction.response}
    </p>;
  }
  return visible ? <p className="hud-notice" role="status">{text}</p> : null;
}
