"use client";

import { ArrowDown, ChevronDown, ChevronUp, MessageCircle } from "lucide-react";
import { memo, useId, useLayoutEffect, useRef, useState } from "react";
import { addNearbyMessages, CHAT_RADIUS } from "@/lib/nearby-chat.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { PersonalMutes } from "./personal-mutes";

type Entry = {
  key: string;
  username: string;
  id: number;
  text: string;
  kind: "self" | "teammate" | "instructor" | "other";
};

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// Movement and typing updates leave existing rows untouched.
const HistoryLine = memo(function HistoryLine({ message }: { message: Entry }) {
  return <li className={`nearby-line ${message.kind}`}>
    <time dateTime={new Date(message.id).toISOString()}>{clock.format(message.id)}</time>
    <bdi className="nearby-author">{message.kind === "self" ? "You" : message.username}</bdi>{" "}
    <bdi>{message.text}</bdi>
  </li>;
});

function initiallyCollapsed(key: string) {
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) return saved === "1";
  } catch { /* Storage is optional. */ }
  return window.matchMedia("(max-height: 500px), (max-width: 600px)").matches;
}

export function NearbyHistory({ players, self, mutes, open }: {
  players: NearbyPlayer[];
  self: NearbyPlayer;
  mutes: PersonalMutes["settings"];
  open: () => void;
}) {
  const preference = `ctf-rpg:nearby-collapsed:${self.username}`;
  const [collapsed, setCollapsed] = useState(() => initiallyCollapsed(preference));
  const [history, setHistory] = useState<Entry[]>([]);
  const list = useRef<HTMLOListElement>(null);
  const id = useId();
  // A snapshot of read keys also handles simultaneous speakers and a full feed.
  const [pausedAt, setPausedAt] = useState<Set<string> | null>(() => collapsed ? new Set() : null);
  // The merge preserves identity for repeated presence polls, including
  // long-lived bubbles already pushed out of the bounded history.
  const next = addNearbyMessages(history, players, self);
  if (next !== history) setHistory(next);
  const messages = history.filter(entry => {
    if (!mutes || entry.kind !== "other") return true;
    return !(Object.hasOwn(mutes.overrides, entry.username) ? mutes.overrides[entry.username] : mutes.muteAll);
  });
  const unread = pausedAt ? messages.filter(m => m.kind !== "self" && !pausedAt.has(m.key)).length : 0;
  useLayoutEffect(() => {
    const el = list.current;
    if (pausedAt || !el) return;
    const follow = () => { el.scrollTop = el.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [history, pausedAt, mutes]);
  function toggle() {
    setPausedAt(collapsed ? null : new Set(messages.map(m => m.key)));
    setCollapsed(!collapsed);
    try { localStorage.setItem(preference, collapsed ? "0" : "1"); } catch { /* Session only. */ }
  }
  const action = collapsed ? "Expand nearby chat history" : "Collapse nearby chat history";
  return <section className="nearby-feed" aria-label="Nearby chat history" data-collapsed={collapsed}>
    <ol ref={list} id={id} className="nearby-lines" hidden={collapsed}
      aria-label="Recent nearby messages" tabIndex={0}
      onKeyDown={event => {
        if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key))
          event.stopPropagation();
      }}
      onScroll={event => {
        if (collapsed) return;
        const el = event.currentTarget;
        const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop <= 5;
        if (atEnd && pausedAt) setPausedAt(null);
        if (!atEnd && !pausedAt) setPausedAt(new Set(messages.map(m => m.key)));
      }}>
      {!messages.length && <li className="nearby-empty">Chat with players within {CHAT_RADIUS} squares.</li>}
      {messages.map(message => <HistoryLine key={message.key} message={message} />)}
    </ol>
    <div className="nearby-feed-bar">
      <button type="button" className="nearby-launch" onClick={open} aria-keyshortcuts="T"
        aria-haspopup="dialog" title="Send a nearby message (T)">
        <MessageCircle size={16} /> Nearby chat <kbd>T</kbd>
      </button>
      {!collapsed && pausedAt && <button type="button" className="nearby-latest"
        aria-label="Jump to latest nearby messages" onClick={() => setPausedAt(null)}>
        <ArrowDown size={14} /> {unread ? `${unread} new` : "Latest"}
      </button>}
      <button type="button" className="nearby-toggle" title={action} onClick={toggle}
        aria-controls={id} aria-expanded={!collapsed} aria-label={unread && collapsed ? `${action}, ${unread} new` : action}>
        {collapsed && unread > 0 && <span className="nearby-unread">{unread}</span>}
        {collapsed ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button>
    </div>
  </section>;
}
