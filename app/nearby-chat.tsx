"use client";

import { MessageCircle, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CHAT_RADIUS, SPEECH_LIMIT, TYPING_IDLE_MS, speechText } from "@/lib/nearby-chat.mjs";
import type { NearbyPlayer } from "./use-player-presence";
import type { PersonalMutes } from "./personal-mutes";
import { NearbyHistory } from "./nearby-history";

export function NearbyChat({ say, onTyping, players, self, mutes }: {
  players: NearbyPlayer[];
  self: NearbyPlayer;
  mutes: PersonalMutes["settings"];
  say: (text: string) => Promise<string | undefined>;
  onTyping: (active: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function typing(active: boolean) {
    clearTimeout(idle.current);
    onTyping(active);
    if (active) idle.current = setTimeout(() => onTyping(false), TYPING_IDLE_MS);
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
    <NearbyHistory players={players} self={self} mutes={mutes} open={open} />
    <dialog className="nearby-composer" ref={dialog} aria-label="Nearby chat"
      onClose={() => {
        typing(false);
        setError("");
        setDraft("");
        document.querySelector<HTMLCanvasElement>(".immersive-map canvas")?.focus({ preventScroll: true });
      }}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (sending || !speechText(draft)) return;
        typing(false);
        setSending(true);
        setError("");
        const problem = await say(draft);
        setSending(false);
        if (problem) {
          setError(problem);
          input.current?.focus();
        } else dialog.current?.close();
      }}>
        <div className="nearby-heading">
          <MessageCircle size={16} />
          <strong>Nearby chat</strong>
          <span>Within {CHAT_RADIUS} squares</span>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close nearby chat" title="Close (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="nearby-entry">
          <input ref={input} aria-label="Message nearby players" placeholder="Say something nearby…"
            maxLength={SPEECH_LIMIT} autoComplete="off" enterKeyHint="send" dir="auto"
            readOnly={sending} value={draft} onBlur={() => typing(false)}
            onChange={event => {
              setDraft(event.target.value);
              setError("");
              typing(!!speechText(event.target.value));
            }} />
          <span>{draft.length}/{SPEECH_LIMIT}</span>
          <button type="submit" aria-label="Send nearby message" title="Send (Enter)" disabled={sending || !speechText(draft)}>
            <Send size={18} />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  </>;
}
