import { EMOTE_DURATION_MS } from "../lib/player-emotes.mjs";
import { NEARBY_HISTORY_LIMIT } from "../lib/nearby-chat.mjs";
import { chatClearedThrough } from "./chat-history.mjs";
import { canMuteOther } from "./personal-mutes.mjs";
import { presenceSettings } from "./presence.mjs";
import { registrationSettings } from "./registration-settings.mjs";
import { teamFeatures, teamPolicy } from "./team-social.mjs";

const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Resolve the peer by account ID, never by a display name or team. Both the
// inbox and the thread apply the current membership, mute and visibility rules.
const peerFields = `s.id,s.username,s.role,s.managed,s.provisioned,m.team,
  COALESCE(pm.muted,ps.mute_all,0) AS personal_mute`;
const peerTables = `LEFT JOIN team_members m ON m.user=s.id
  LEFT JOIN teams t ON t.id=m.team
  LEFT JOIN personal_chat_mutes pm ON pm.user=? AND pm.target=s.id
  LEFT JOIN personal_chat_settings ps ON ps.user=?`;

function permitted(peer, config, { admin, own, features, visibility, registration }) {
  const account = config.accounts.users.find(a => a.username === peer.username);
  const instructor = (peer.managed ? peer.role : account?.role) === "admin";
  const internal = admin || instructor || (own && own === peer.team);
  return (registration || account || peer.provisioned) && (peer.team || instructor) &&
    (visibility === "all" || (visibility === "team" && internal)) && teamPolicy(features, internal).messaging;
}

export async function privateInbox(db, config, context) {
  const { viewer: { id }, own, cleared, reads } = context;
  const { visibility } = await presenceSettings(db, config);
  if (visibility === "off") return [];
  // Keep the regular heartbeat small. No private text is sent until the
  // participant actually selects this thread.
  const rows = (await db.prepare(`WITH mine AS (
      SELECT recipient_user peer,id,created_at,1 outgoing FROM private_messages WHERE sender_user=? AND created_at>?
      UNION ALL
      SELECT sender_user peer,id,created_at,0 outgoing FROM private_messages WHERE recipient_user=? AND created_at>?
    ), ranked AS (
      SELECT mine.*, ROW_NUMBER() OVER (PARTITION BY peer,outgoing ORDER BY created_at DESC,mine.id DESC) AS rn,
        SUM(created_at>COALESCE(r.value,?)) OVER (PARTITION BY peer,outgoing) AS unread,
        COUNT(*) OVER (PARTITION BY peer,outgoing) AS total
      FROM mine LEFT JOIN json_each(?) r ON r.key='dm-'||peer
    )
    SELECT ${peerFields},a.id latest,a.created_at,a.outgoing,a.unread,a.total
    FROM ranked a JOIN students s ON s.id=a.peer ${peerTables}
    WHERE a.rn=1 AND s.disabled=0 AND COALESCE(t.disabled,0)=0
    ORDER BY a.created_at DESC,a.id DESC`)
    .bind(id, cleared, id, cleared, reads.baseline, JSON.stringify(reads.through), id, id).all()).results;
  if (!rows.length) return [];
  const registration = (await registrationSettings(db, config)).allowRegistration;
  const contacts = new Map();
  const now = Date.now();
  for (const row of rows) {
    if (!permitted(row, config, { ...context, visibility, registration })) continue;
    if (!row.outgoing && row.personal_mute && canMuteOther(config, own, row)) continue;
    if (!contacts.has(row.id)) contacts.set(row.id, {
      chatId: row.id, username: row.username, latestAt: row.created_at, latest: row.latest,
      outgoing: !!row.outgoing, remainingMs: Math.max(0, row.created_at + EMOTE_DURATION_MS - now),
      unreadCount: 0, total: 0,
    });
    const contact = contacts.get(row.id);
    contact.total += row.total;
    if (!row.outgoing) contact.unreadCount = row.unread;
  }
  return [...contacts.values()];
}

export async function handlePrivateMessages(req, { db, config, user, platformAdmin, themeRevision }) {
  const viewer = await user(req);
  if (!viewer) return reply({ error: "Sign in to chat." }, 401);
  if (!["GET", "POST"].includes(req.method)) return reply({ error: "Method not allowed." }, 405);
  const sending = req.method === "POST";
  const body = sending ? await req.json() : null;
  const target = sending ? body?.chatId : new URL(req.url).searchParams.get("with");
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (typeof target !== "string" || !target || target.length > 200 || target === viewer.id ||
      (sending && (!text || text.length > 1000 || typeof body.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id))))
    return reply({ error: "Choose another player and write 1–1000 characters." }, 400);

  const admin = platformAdmin || viewer.role === "admin";
  const account = await db.prepare(`SELECT m.team,s.muted,t.muted AS team_muted FROM students s
    LEFT JOIN team_members m ON m.user=s.id LEFT JOIN teams t ON t.id=m.team
    WHERE s.id=? AND s.disabled=0 AND COALESCE(t.disabled,0)=0`).bind(viewer.id).first();
  const own = account?.team;
  const peer = await db.prepare(`SELECT ${peerFields} FROM students s ${peerTables}
    WHERE s.id=? AND s.disabled=0 AND COALESCE(t.disabled,0)=0`).bind(viewer.id, viewer.id, target).first();
  const unavailable = () => reply({ error: "Private chat with this player is unavailable." }, 403);
  if (!account || (!admin && !own) || !peer || (sending && body.username !== peer.username)) return unavailable();
  const features = await teamFeatures(db, config);
  const { visibility } = await presenceSettings(db, config);
  const registration = (await registrationSettings(db, config)).allowRegistration;
  if (!permitted(peer, config, { admin, own, features, visibility, registration })) return unavailable();

  const pair = "(sender_user=? AND recipient_user=?) OR (sender_user=? AND recipient_user=?)";
  const ids = [viewer.id, target, target, viewer.id];
  if (!sending) {
    const muted = peer.personal_mute && canMuteOther(config, own, peer);
    const cleared = await chatClearedThrough(db, viewer.id);
    const rows = (await db.prepare(`SELECT id,text,created_at AS createdAt,sender_user=? AS mine
      FROM private_messages WHERE (${pair}) AND created_at>? AND (?=0 OR sender_user=?)
      ORDER BY created_at DESC,id DESC LIMIT ?`)
      .bind(viewer.id, ...ids, cleared, +muted, viewer.id, NEARBY_HISTORY_LIMIT).all()).results;
    return reply({ messages: rows.reverse() });
  }

  if (account.muted || account.team_muted)
    return reply({ error: "An administrator muted your account or team. You can still read messages." }, 403);

  // Only start conversations with a player currently in the same room.
  // Once introduced, the two participants can reply from different rooms.
  const now = Date.now();
  const introduced = await db.prepare(`SELECT 1 WHERE EXISTS(SELECT 1 FROM private_messages WHERE ${pair})
    OR EXISTS(SELECT 1 FROM player_presence a JOIN player_presence b
      ON a.map=b.map AND a.theme_revision=b.theme_revision
      WHERE a.user=? AND b.user=? AND a.theme_revision=? AND a.updated_at>? AND b.updated_at>?
      AND EXISTS(SELECT 1 FROM sessions WHERE user=b.user AND expires>?))`)
    .bind(...ids, viewer.id, target, themeRevision, now - 20000, now - 20000, now).first();
  if (!introduced)
    return reply({ error: "Find this player in your room to start chatting." }, 409);

  const result = await db.prepare(`INSERT OR IGNORE INTO private_messages(id,sender_user,recipient_user,text,created_at)
    SELECT ?,s.id,?,?,? FROM students s LEFT JOIN team_members m ON m.user=s.id LEFT JOIN teams t ON t.id=m.team
    WHERE s.id=? AND s.muted=0 AND s.disabled=0 AND COALESCE(t.muted,0)=0 AND COALESCE(t.disabled,0)=0
      AND (?=1 OR m.team=?) AND (SELECT COUNT(*) FROM private_messages WHERE sender_user=s.id AND created_at>?)<5`)
    .bind(body.id, target, text, now, viewer.id, +admin, own ?? null, now - 60000).run();
  if (!result.meta.changes) {
    const prior = await db.prepare("SELECT recipient_user,text FROM private_messages WHERE id=? AND sender_user=?")
      .bind(body.id, viewer.id).first();
    if (prior && (prior.recipient_user !== target || prior.text !== text))
      return reply({ error: "Message ID already used." }, 409);
    if (!prior) return reply({ error: "You can send five private messages per minute. Wait a moment and try again." }, 429);
  }
  return reply({ sent: true });
}
