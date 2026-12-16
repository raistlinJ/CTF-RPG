"use client";

import { LockKeyhole, UserRound, Send, X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { CHAT_RADIUS, SPEECH_LIMIT, TYPING_IDLE_MS, speechText } from "@/lib/nearby-chat.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { PersonalMutes } from "./personal-mutes";
import { ChatChannels, NearbyHistory, type Channel } from "./nearby-history";
import { usePrivateChat } from "./use-private-chat";
import type { Contact, ConversationInbox } from "./use-conversation-inbox";
import { useTeamChat } from "./use-team-chat";
import { PLAYER_EMOTES } from "@/lib/player-emotes.mjs";

export type ChatHandle = { openPrivate: (contact: Contact) => void };

export function NearbyChat({ ref, onDetails, say, onTyping, players, self, mutes, map, nearbyAllowed, team, inbox, onTeamSent }: {
  ref: Ref<ChatHandle>;
  onDetails: (player: NearbyPlayer) => void;
  map: string;
  nearbyAllowed: boolean;
  team?: string;
  inbox: ConversationInbox;
  onTeamSent: () => void;
  players: NearbyPlayer[];
  self: NearbyPlayer;
  mutes: PersonalMutes["settings"];
  say: (text: string) => Promise<string | undefined>;
  onTyping: (active: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [channel, setChannel] = useState<Channel>(nearbyAllowed ? "nearby" : "team");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [peer, setPeer] = useState<Contact>();
  const [reveal, setReveal] = useState(0);
  const nearby = channel === "nearby";
  const direct = channel === "private";
  const privateChat = usePrivateChat(inbox, self.username, direct ? peer : undefined);
  const player = players.find(p => peer && p.chatId === peer.chatId);
  const isTeam = channel === "team";
  const teamChat = useTeamChat(team, self.username, inbox, onTeamSent, isTeam);
  const draftKey = direct ? "dm-" + peer?.chatId : channel;
  const draft = drafts[draftKey] ?? "";
  const limit = nearby ? SPEECH_LIMIT : 1000;
  const text = nearby ? speechText(draft) : draft.trim();
  const label = direct ? "Private" : isTeam ? "Team" : "Nearby";
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function typing(active: boolean) {
    clearTimeout(idle.current);
    onTyping(active && nearby);
    if (active && nearby) idle.current = setTimeout(() => onTyping(false), TYPING_IDLE_MS);
  }
  useEffect(() => {
    const stop = () => {
      clearTimeout(idle.current);
      onTyping(false);
    };
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("blur", stop);
      stop();
    };
  }, [onTyping]);

  function select(next: Channel, contact?: Contact) {
    if (sending) return;
    typing(false);
    if (next === "private") {
      const recipient = contact ?? inbox.direct.find(c => c.unreadCount) ?? peer ?? inbox.direct[0];
      if (!recipient) return;
      setPeer(recipient);
      setReveal(n => n + 1);
    }
    setChannel(next);
    setError("");
    if (dialog.current?.open) input.current?.focus();
  }
  function change(value: string) {
    setDrafts(previous => ({ ...previous, [draftKey]: value }));
    setError("");
    typing(!!speechText(value));
  }
  const channels = { channel, select, nearbyAllowed, teamAllowed: !!team, disabled: sending,
    privateAllowed: !!peer || inbox.direct.length > 0,
    privateUnread: inbox.direct.reduce((sum, c) => sum + c.unreadCount, 0) };
  const recipient = direct && peer && <div className="private-recipient">
    <LockKeyhole size={14} /> Private
    <select aria-label="Private conversation" value={peer.chatId} disabled={sending}
      onChange={e => select("private", inbox.direct.find(c => c.chatId === e.target.value))}>
      {!inbox.direct.some(c => c.chatId === peer.chatId) && <option value={peer.chatId}>@{peer.username}</option>}
      {inbox.direct.map(c => <option key={c.chatId} value={c.chatId}>
        @{c.username}{c.unreadCount ? ` (${c.unreadCount} new)` : ""}
      </option>)}
    </select>
    {player && <button type="button" disabled={sending} aria-label={`View player ${player.username}`}
      title="Player details, reactions and mute options" onClick={() => {
        dialog.current?.close();
        onDetails(player);
      }}><UserRound size={16} /></button>}
  </div>;
  function open() {
    dialog.current?.showModal();
    input.current?.focus();
  }
  useImperativeHandle(ref, () => ({
    openPrivate(contact) {
      if (sending) return;
      select("private", contact);
      // Stay in the original click/tap gesture so mobile browsers can open the keyboard.
      open();
    },
  }));
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "t" || event.defaultPrevented || event.repeat || event.isComposing ||
          event.altKey || event.ctrlKey || event.metaKey ||
          document.activeElement?.closest("input,textarea,select,[contenteditable=true]") ||
          document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]')) return;
      event.preventDefault();
      open();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return <>
    <NearbyHistory key={map} players={players} self={self} mutes={mutes} open={open}
      channels={channels} teamChat={teamChat} privateChat={privateChat}
      recipient={recipient} reveal={reveal} />
    <dialog className="nearby-composer" ref={dialog} aria-label={`${label} chat`}
      onClose={() => {
        typing(false);
        setError("");
        setDrafts({});
        document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus({ preventScroll: true });
      }}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (sending || !text) return;
        typing(false);
        setSending(true);
        setError("");
        const problem = direct ? await privateChat.send(text) : isTeam ? await teamChat.send(text) : await say(text);
        setSending(false);
        if (problem) {
          setError(problem);
          input.current?.focus();
        } else dialog.current?.close();
      }}>
        <div className="nearby-heading">
          <ChatChannels {...channels} />
          {direct ? recipient : <span>{isTeam ? "Team only · All rooms" : `Within ${CHAT_RADIUS} squares`}</span>}
          <button type="button" onClick={() => dialog.current?.close()} aria-label={`Close ${channel} chat`} title="Close (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="nearby-entry">
          <input ref={input} aria-label={direct ? `Private message to ${peer?.username}` : isTeam ? "Message your team" : "Message nearby players"}
            placeholder={direct ? `Message @${peer?.username} privately…` : isTeam ? "Message your team…" : "Say something nearby…"}
            maxLength={limit} autoComplete="off" enterKeyHint="send" dir="auto"
            readOnly={sending} value={draft} onBlur={() => typing(false)}
            onChange={event => change(event.target.value)} />
          <span>{draft.length}/{limit}</span>
          <button type="submit" aria-label={`Send ${channel} message`} title="Send (Enter)" disabled={sending || !text}>
            <Send size={18} />
          </button>
        </div>
        <div className="chat-quick-emoji" role="group" aria-label="Insert emoji">
          {PLAYER_EMOTES.map(({ emoji, label }) => <button key={emoji} type="button" aria-label={label}
            disabled={sending || draft.length + emoji.length > limit} onClick={() => {
              change(draft + emoji);
              input.current?.focus();
            }}>{emoji}</button>)}
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  </>;
}
