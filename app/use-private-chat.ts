"use client";

import { useEffect, useRef, useState } from "react";
import { clientUuid } from "@/lib/client-uuid.mjs";
import type { Contact, ConversationInbox } from "./use-conversation-inbox";
import type { ChatLine } from "./use-team-chat";

type Message = { id: string; mine: number; text: string; createdAt: number };
const empty: ChatLine[] = [];

export function usePrivateChat(inbox: ConversationInbox, self: string, peer?: Contact) {
  const thread = inbox.direct.find(c => c.chatId === peer?.chatId);
  const version = thread && JSON.stringify([thread.chatId, thread.latest, thread.total]);
  const [snapshot, setSnapshot] = useState<{ version: string; lines: ChatLine[]; error?: string }>();
  const pending = useRef<{ id: string; chatId: string; text: string } | null>(null);
  const chatId = peer?.chatId;
  const username = peer?.username;
  useEffect(() => {
    if (!version || !chatId || !username) return;
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout>;
    async function load(target: string, name: string, key: string) {
      try {
        const response = await fetch("/api/private-messages?with=" + encodeURIComponent(target),
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) });
        const data = await response.json() as { messages: Message[] };
        if (!response.ok) throw Error();
        const lines = data.messages.map((m): ChatLine => ({
          key: m.id, username: m.mine ? self : name, id: m.createdAt, text: m.text, kind: m.mine ? "self" : "other",
        }));
        if (!controller.signal.aborted) setSnapshot({ version: key, lines });
      } catch {
        if (controller.signal.aborted) return;
        setSnapshot({ version: key, lines: [], error: "Private chat is reconnecting…" });
        retry = setTimeout(() => void load(target, name, key), 5000);
      }
    }
    void load(chatId, username, version);
    return () => { clearTimeout(retry); controller.abort(); };
  }, [chatId, username, self, version]);

  async function send(text: string) {
    if (!chatId || !username) return "Select a player first.";
    if (pending.current?.chatId !== chatId || pending.current.text !== text)
      pending.current = { id: clientUuid(), chatId, text };
    try {
      const response = await fetch("/api/private-messages", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...pending.current, username }), signal: AbortSignal.timeout(15000),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) return result.error || "Could not send private message.";
      pending.current = null;
      inbox.refresh();
    } catch {
      return "Connection lost. Retry to send this private message safely.";
    }
  }

  const current = version && snapshot?.version === version ? snapshot : undefined;
  return {
    lines: current?.lines ?? empty,
    status: inbox.error || current?.error || (inbox.loading || (version && !current) ? "Loading private chat…" : ""),
    unread: thread?.unreadCount ?? 0,
    send,
    read() {
      if (thread?.unreadCount && current?.lines.length)
        inbox.markRead("dm-" + thread.chatId, thread.latestAt);
    },
  };
}
