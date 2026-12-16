"use client";

import { ArrowDown, ChevronDown, ChevronUp, MessageCirclePlus, LockKeyhole, MapPin, UsersRound } from "lucide-react";
import { type ReactNode, memo, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { addNearbyMessages, CHAT_RADIUS } from "@/lib/nearby-chat.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { PersonalMutes } from "./personal-mutes";
import type { usePrivateChat } from "./use-private-chat";
import type { ChatLine as Entry, useTeamChat } from "./use-team-chat";

export type Channel = "nearby" | "team" | "private";
type Channels = {
  channel: Channel;
  select: (channel: Channel) => void;
  nearbyAllowed: boolean;
  teamAllowed: boolean;
  privateAllowed: boolean;
  privateUnread: number;
  disabled: boolean;
  nearbyUnread?: number;
  teamUnread?: number;
};

export function ChatChannels({ channel, select, nearbyAllowed, teamAllowed, privateAllowed, privateUnread, disabled, nearbyUnread, teamUnread }: Channels) {
  return <div className="chat-channels" role="group" aria-label="Chat channel">
    {nearbyAllowed && <button type="button" aria-pressed={channel === "nearby"} disabled={disabled}
      onClick={() => select("nearby")}><MapPin size={14} /> Nearby
      {!!nearbyUnread && <span className="nearby-unread">{nearbyUnread}</span>}</button>}
    {teamAllowed && <button type="button" aria-pressed={channel === "team"} disabled={disabled}
      onClick={() => select("team")}><UsersRound size={14} /> Team
      {!!teamUnread && <span className="nearby-unread">{teamUnread}</span>}</button>}
    {privateAllowed && <button type="button" aria-pressed={channel === "private"} disabled={disabled}
      className="private-tab" title="Private messages" onClick={() => select("private")}><LockKeyhole size={14} /> DM
      {!!privateUnread && <span className="nearby-unread">{privateUnread}</span>}</button>}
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

export function NearbyHistory({ players, self, mutes, open, channels, teamChat, privateChat, recipient, reveal }: {
  privateChat: ReturnType<typeof usePrivateChat>;
  recipient: ReactNode;
  reveal: number;
  channels: Channels;
  teamChat: ReturnType<typeof useTeamChat>;
  players: NearbyPlayer[];
  self: NearbyPlayer;
  mutes: PersonalMutes["settings"];
  open: () => void;
}) {
  const preference = `ctf-rpg:nearby-collapsed:${self.username}`;
  // Landscape opens compactly on each rotation. Its temporary expansion
  // never overwrites the player's saved portrait or desktop preference.
  const [orientation] = useState(() => window.matchMedia("(pointer: coarse) and (orientation: landscape)"));
  const [landscape, setLandscape] = useState(orientation.matches);
  const [normalCollapsed, setNormalCollapsed] = useState(() => initiallyCollapsed(preference));
  const [landscapeCollapsed, setLandscapeCollapsed] = useState(true);
  const collapsed = landscape ? landscapeCollapsed : normalCollapsed;
  const setCollapsed = landscape ? setLandscapeCollapsed : setNormalCollapsed;
  const [history, setHistory] = useState<Entry[]>([]);
  const list = useRef<HTMLOListElement>(null);
  const id = useId();
  const { channel } = channels;
  const team = channel === "team";
  const direct = channel === "private";
  const chat = direct ? privateChat : team ? teamChat : null;
  const [paused, setPaused] = useState<Channel | null>(null);
  useLayoutEffect(() => {
    function rotate() {
      setLandscape(orientation.matches);
      setLandscapeCollapsed(true);
      setPaused(null);
    }
    orientation.addEventListener("change", rotate);
    return () => orientation.removeEventListener("change", rotate);
  }, [orientation]);
  const [seen, setSeen] = useState<Entry[]>([]);
  const [lastReveal, setLastReveal] = useState(reveal);
  if (lastReveal !== reveal) {
    setLastReveal(reveal);
    setCollapsed(false);
    setPaused(null);
  }
  const following = !collapsed && paused !== channel;
  // Keep nearby bubbles in history while reading other conversations.
  const next = addNearbyMessages(history, players, self);
  if (next !== history) setHistory(next);
  if (!chat && following && seen !== next) setSeen(next);
  const nearby = history.filter(entry => {
    if (!mutes || entry.kind !== "other") return true;
    return !(Object.hasOwn(mutes.overrides, entry.username) ? mutes.overrides[entry.username] : mutes.muteAll);
  });
  const messages = chat?.lines ?? nearby;
  const nearbyUnread = nearby.filter(m => m.kind !== "self" && !seen.includes(m)).length;
  const unread = chat?.unread ?? nearbyUnread;
  useEffect(() => {
    if (chat && following && !document.hidden && chat.unread) chat.read();
  }, [following, chat]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!following || !el) return;
    const follow = () => { el.scrollTop = el.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [history, following, mutes, channel, teamChat.lines, privateChat.lines, reveal]);
  function toggle() {
    setPaused(null);
    setCollapsed(!collapsed);
    if (landscape) return;
    try { localStorage.setItem(preference, collapsed ? "0" : "1"); } catch { /* Session only. */ }
  }
  const action = `${collapsed ? "Expand" : "Collapse"} ${channel} chat history`;
  return <section className="nearby-feed" aria-label="Chat history" data-collapsed={collapsed}>
    {!collapsed && recipient}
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
      {chat?.status && <li className="nearby-empty">{chat.status}</li>}
      {!messages.length && !chat?.status && <li className="nearby-empty">
        {direct ? "Only you two can see this conversation." : team ? "Chat with teammates in any room." : `Chat with players within ${CHAT_RADIUS} squares.`}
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
        aria-haspopup="dialog" aria-label={direct ? "Private chat" : team ? "Team chat" : "Nearby chat"} title={`Send a ${channel} message (T)`}>
        <MessageCirclePlus size={16} /><kbd>T</kbd>
      </button>
      <button type="button" className="nearby-toggle" title={action} onClick={toggle}
        aria-controls={id} aria-expanded={!collapsed} aria-label={action}>
        {collapsed ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button>
    </div>
  </section>;
}
