"use client";
import { useEffect, useRef, useState } from "react";
import { clientUuid } from "@/lib/client-uuid.mjs";
import { NEARBY_HISTORY_LIMIT } from "@/lib/nearby-chat.mjs";
import type { ConversationInbox } from "./use-conversation-inbox";

export type ChatLine = {
  key: string; username: string; id: number; text: string;
  kind: "self" | "teammate" | "instructor" | "other";
  toUser?: string | null;
};

type Message = {
  id: string; sender: string; createdAt: number; text: string | null;
  fromTeam: { id: string } | null; toTeam: { id: string }; toUser?: string | null;
};

const emptyLines: ChatLine[] = [];

export function useTeamChat(team: string | undefined, username: string, inbox: ConversationInbox, sent: () => void, active: boolean) {
  const thread = inbox.conversations.find(c => c.isYourTeam && c.id === team);
  const latest = thread?.preview.id;
  const [snapshot, setSnapshot] = useState<{ latest: string; lines: ChatLine[]; error?: string }>();
  if (!latest && snapshot) setSnapshot(undefined);
  const pending = useRef<{ id: string; team: string; text: string } | null>(null);

  // Inbox updates already arrive from every room. Fetch a conversation only
  // when its preview changes, reusing the same thread as the phone UI.
  useEffect(() => {
    if (!active || !team || !latest) return;
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout>;
    async function load(target: string, version: string) {
      try {
        const response = await fetch("/api/team-social?view=conversation&team=" + encodeURIComponent(target),
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) });
        const data = await response.json() as { ownTeam: string; messages: Message[]; error?: string };
        if (!response.ok || data.ownTeam !== target) throw Error(data.error || "Team chat unavailable.");
        const lines = data.messages.flatMap((m): ChatLine[] =>
          m.fromTeam?.id === target && m.toTeam.id === target && m.text !== null
            ? [{ key: m.id, username: m.sender, id: m.createdAt, text: m.text, toUser: m.toUser,
                kind: m.sender === username ? "self" : "teammate" }] : []);
        if (!controller.signal.aborted) setSnapshot({ latest: version, lines: lines.slice(-NEARBY_HISTORY_LIMIT) });
      } catch {
        if (controller.signal.aborted) return;
        setSnapshot({ latest: version, lines: [], error: "Team chat is reconnecting…" });
        retry = setTimeout(() => void load(target, version), 5000);
      }
    }
    void load(team, latest);
    return () => { clearTimeout(retry); controller.abort(); };
  }, [active, latest, team, username]);

  async function send(text: string) {
    if (!team) return "Team chat unavailable.";
    try {
      if (pending.current?.text !== text || pending.current.team !== team)
        pending.current = { id: clientUuid(), text, team };
      const response = await fetch("/api/team-social", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...pending.current, ownTeamOnly: true }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) return result.error || "Could not send team message.";
      pending.current = null;
      inbox.refresh();
      sent();
    } catch {
      return "Connection lost. Retry to send this team message safely.";
    }
  }

  return {
    lines: latest && snapshot ? snapshot.lines : emptyLines,
    unread: thread?.unreadCount ?? 0,
    status: inbox.error || (latest && snapshot?.error) || (inbox.loading || (latest && !snapshot) ? "Loading team chat…" : ""),
    send,
    read() {
      const at = snapshot?.lines.at(-1)?.id;
      if (team && latest && latest === snapshot?.latest && at && thread?.unreadCount)
        inbox.markRead(team, at);
    },
  };
}
