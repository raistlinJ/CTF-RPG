"use client";

import { ArrowDown, ChevronDown, ChevronUp, MessageCirclePlus, MapPin, UsersRound } from "lucide-react";
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { addNearbyMessages, CHAT_RADIUS } from "@/lib/nearby-chat.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { PersonalMutes } from "./personal-mutes";
import type { ChatLine as Entry, useTeamChat } from "./use-team-chat";

export type Channel = "nearby" | "team";
type Channels = {
  channel: Channel;
  select: (channel: Channel) => void;
  nearbyAllowed: boolean;
  teamAllowed: boolean;
  disabled: boolean;
  nearbyUnread?: number;
  teamUnread?: number;
};

export function ChatChannels({ channel, select, nearbyAllowed, teamAllowed, disabled, nearbyUnread, teamUnread }: Channels) {
  return <div className="chat-channels" role="group" aria-label="Chat channel">
    {nearbyAllowed && <button type="button" aria-pressed={channel === "nearby"} disabled={disabled}
      onClick={() => select("nearby")}><MapPin size={14} /> Nearby
      {!!nearbyUnread && <span className="nearby-unread">{nearbyUnread}</span>}</button>}
    {teamAllowed && <button type="button" aria-pressed={channel === "team"} disabled={disabled}
      onClick={() => select("team")}><UsersRound size={14} /> Team
      {!!teamUnread && <span className="nearby-unread">{teamUnread}</span>}</button>}
  </div>;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// Movement and typing updates leave existing rows untouched.
const HistoryLine = memo(function HistoryLine({ message }: { message: Entry }) {
  return <li className={`nearby-line ${message.kind}`}>
    <time dateTime={new Date(message.id).toISOString()}>{clock.format(message.id)}</time>
    <bdi className="nearby-author">{message.kind === "self" ? "You" : message.username}</bdi>{" "}
    {message.toUser && <small>→ {message.kind === "self" ? message.toUser : "you"} </small>}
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

export function NearbyHistory({ players, self, mutes, open, channels, teamChat }: {
  channels: Channels;
  teamChat: ReturnType<typeof useTeamChat>;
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
  const { channel } = channels;
  const team = channel === "team";
  const [paused, setPaused] = useState<Channel | null>(null);
  const [seen, setSeen] = useState<Entry[]>([]);
  const following = !collapsed && paused !== channel;
  // Merge even on the Team tab so delivered nearby bubbles aren't lost.
  const next = addNearbyMessages(history, players, self);
  if (next !== history) setHistory(next);
  if (!team && following && seen !== next) setSeen(next);
  const nearby = history.filter(entry => {
    if (!mutes || entry.kind !== "other") return true;
    return !(Object.hasOwn(mutes.overrides, entry.username) ? mutes.overrides[entry.username] : mutes.muteAll);
  });
  const messages = team ? teamChat.lines : nearby;
  const nearbyUnread = nearby.filter(m => m.kind !== "self" && !seen.includes(m)).length;
  const unread = team ? teamChat.unread : nearbyUnread;
  useEffect(() => {
    if (team && following && !document.hidden && teamChat.unread) teamChat.read();
  }, [team, following, teamChat]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!following || !el) return;
    const follow = () => { el.scrollTop = el.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [history, following, mutes, channel, teamChat.lines]);
  function toggle() {
    setPaused(null);
    setCollapsed(!collapsed);
    try { localStorage.setItem(preference, collapsed ? "0" : "1"); } catch { /* Session only. */ }
  }
  const action = `${collapsed ? "Expand" : "Collapse"} ${channel} chat history`;
  return <section className="nearby-feed" aria-label="Chat history" data-collapsed={collapsed}>
    <ol key={channel} ref={list} id={id} className="nearby-lines" hidden={collapsed}
      aria-label={`Recent ${channel} messages`} tabIndex={0}
      onKeyDown={event => {
        if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key))
          event.stopPropagation();
      }}
      onScroll={event => {
        if (collapsed) return;
        const el = event.currentTarget;
        const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop <= 5;
        setPaused(atEnd ? null : channel);
      }}>
      {team && teamChat.status && <li className="nearby-empty">{teamChat.status}</li>}
      {!messages.length && !(team && teamChat.status) && <li className="nearby-empty">
        {team ? "Chat with teammates in any room." : `Chat with players within ${CHAT_RADIUS} squares.`}
      </li>}
      {messages.map(message => <HistoryLine key={message.key} message={message} />)}
    </ol>
    {!collapsed && !following && <button type="button" className="nearby-latest"
      aria-label={`Jump to latest ${channel} messages`} onClick={() => setPaused(null)}>
      <ArrowDown size={14} /> {unread ? `${unread} new` : "Latest"}
    </button>}
    <div className="nearby-feed-bar">
      <ChatChannels {...channels} nearbyUnread={nearbyUnread} teamUnread={teamChat.unread}
        select={next => {
          setPaused(null);
          if (collapsed) toggle();
          channels.select(next);
        }} />
      <button type="button" className="nearby-launch" onClick={open} aria-keyshortcuts="T"
        aria-haspopup="dialog" aria-label={team ? "Team chat" : "Nearby chat"} title={`Send a ${channel} message (T)`}>
        <MessageCirclePlus size={16} /><kbd>T</kbd>
      </button>
      <button type="button" className="nearby-toggle" title={action} onClick={toggle}
        aria-controls={id} aria-expanded={!collapsed} aria-label={action}>
        {collapsed ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button>
    </div>
  </section>;
}
