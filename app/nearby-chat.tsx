"use client";

import { Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CHAT_RADIUS, SPEECH_LIMIT, TYPING_IDLE_MS, speechText } from "@/lib/nearby-chat.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { PersonalMutes } from "./personal-mutes";
import { ChatChannels, NearbyHistory, type Channel } from "./nearby-history";
import type { ConversationInbox } from "./use-conversation-inbox";
import { useTeamChat } from "./use-team-chat";
import { PLAYER_EMOTES } from "@/lib/player-emotes.mjs";

export function NearbyChat({ say, onTyping, players, self, mutes, map, nearbyAllowed, team, inbox, onTeamSent }: {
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
  const [drafts, setDrafts] = useState({ nearby: "", team: "" });
  const isTeam = channel === "team";
  const teamChat = useTeamChat(team, self.username, inbox, onTeamSent, isTeam);
  const draft = drafts[channel];
  const limit = isTeam ? 1000 : SPEECH_LIMIT;
  const text = isTeam ? draft.trim() : speechText(draft);
  const label = isTeam ? "Team" : "Nearby";
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function typing(active: boolean) {
    clearTimeout(idle.current);
    onTyping(active && !isTeam);
    if (active && !isTeam) idle.current = setTimeout(() => onTyping(false), TYPING_IDLE_MS);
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

  function select(next: Channel) {
    if (sending) return;
    typing(false);
    setChannel(next);
    setError("");
    if (dialog.current?.open) input.current?.focus();
  }
  function change(value: string) {
    setDrafts(previous => ({ ...previous, [channel]: value }));
    setError("");
    typing(!!speechText(value));
  }
  const channels = { channel, select, nearbyAllowed, teamAllowed: !!team, disabled: sending };
  function open() {
    dialog.current?.showModal();
    input.current?.focus();
  }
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
      channels={channels} teamChat={teamChat} />
    <dialog className="nearby-composer" ref={dialog} aria-label={`${label} chat`}
      onClose={() => {
        typing(false);
        setError("");
        setDrafts({ nearby: "", team: "" });
        document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus({ preventScroll: true });
      }}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (sending || !text) return;
        typing(false);
        setSending(true);
        setError("");
        const problem = isTeam ? await teamChat.send(text) : await say(text);
        setSending(false);
        if (problem) {
          setError(problem);
          input.current?.focus();
        } else dialog.current?.close();
      }}>
        <div className="nearby-heading">
          <ChatChannels {...channels} />
          <span>{isTeam ? "Team only · All rooms" : `Within ${CHAT_RADIUS} squares`}</span>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={`Close ${channel} chat`} title="Close (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="nearby-entry">
          <input ref={input} aria-label={isTeam ? "Message your team" : "Message nearby players"}
            placeholder={isTeam ? "Message your team…" : "Say something nearby…"}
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
