import { playerHints } from "./hint-rewards.mjs";
import { playerCompletions, completionUsersSQL } from "./team-progress.mjs";
import { sharedAggregate } from './shared-cache.mjs';
import { notificationStats } from './notifications.mjs';
import { playerMilestones } from "./progression.mjs";
import { challengeSettings, visibleChallenges, challengeSolveCounts, limitReached, solveCount } from "./challenge-visibility.mjs";
import {
  teamFeatures,
  messageStats,
  sharedTeamStandings,
  compareTeams,
  teamPolicy,
} from "./team-social.mjs";
import { scoreboardSettings } from "./social-controls.mjs";
import { registrationSettings } from "./registration-settings.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { emoteDuration, isDanceEmote, isPresenceEmote } from "../lib/player-emotes.mjs";
import { inEarshot, SPEECH_LIMIT, SPEECH_MS, TYPING_TTL_MS, speechText } from "../lib/nearby-chat.mjs";
import { canMuteOther } from "./personal-mutes.mjs";
import { teamEmojiActivity } from "./team-emojis.mjs";
// Read-only presence requests share the reachable tile cache until the map changes.
const engines = new WeakMap();
const modes = ["off", "team", "all"];
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function presenceSettings(db, config) {
  const row = await db
    .prepare(
      "SELECT visibility,revision FROM presence_settings WHERE id='active'",
    )
    .bind()
    .first();
  return (
    row || { visibility: config.presence?.visibility || "team", revision: 0 }
  );
}
export async function handlePresence(
  req,
  { db, config, user, platformAdmin, theme, themeRevision, catalog },
) {
  const u = await user(req),
    admin = platformAdmin || u?.role === "admin",
    path = new URL(req.url).pathname;
  if (path === "/api/admin/presence") {
    if (!admin)
      return reply({ error: "Administrator access required." }, u ? 403 : 401);
    const current = await presenceSettings(db, config);
    if (req.method === "GET") return reply(current);
    if (req.method !== "POST")
      return reply({ error: "Method not allowed." }, 405);
    const body = await req.json();
    if (!modes.includes(body.visibility) || !Number.isInteger(body.revision))
      return reply({ error: "Choose a valid player visibility setting." }, 400);
    if (current.revision !== body.revision)
      return reply(
        { error: "Player visibility changed. Reload before saving." },
        409,
      );
    const result = await db
      .prepare(
        "INSERT INTO presence_settings(id,visibility,revision) VALUES('active',?,1) ON CONFLICT(id) DO UPDATE SET visibility=excluded.visibility,revision=presence_settings.revision+1 WHERE presence_settings.revision=?",
      )
      .bind(body.visibility, body.revision)
      .run();
    if (!(result.meta?.changes ?? result.changes))
      return reply(
        { error: "Another administrator saved first. Reload before saving." },
        409,
      );
    return reply(await presenceSettings(db, config));
  }
  if (!u) return reply({ error: "Sign in to see players." }, 401);
  if (req.method === "DELETE") {
    await db
      .prepare("DELETE FROM player_presence WHERE user=?")
      .bind(u.id)
      .run();
    return reply({ ok: true });
  }
  if (req.method !== "POST")
    return reply({ error: "Method not allowed." }, 405);
  const body = await req.json();
  if (!engines.has(theme.world)) engines.set(theme.world, createWorld(theme.world));
  const engine = engines.get(theme.world);
  if (body.themeRevision !== themeRevision)
    return reply({ error: "The map changed. Reload the game.", themeRevision }, 409);
  const speaking = body.say !== undefined;
  const text = speaking ? speechText(body.say) : "";
  if (speaking && (typeof body.map !== "string" || !text))
    return reply({ error: `Enter a message of up to ${SPEECH_LIMIT} characters.` }, 400);
  if (body.emote !== undefined && !isPresenceEmote(body.emote))
    return reply({ error: "Choose a valid emoji reaction." }, 400);
  if (!speaking && (
    typeof body.map !== "string" ||
    !Number.isInteger(body.x) ||
    !Number.isInteger(body.y) ||
    !engine.reachable(body.map, body.x, body.y)
  ))
    return reply({ error: "Invalid player position." }, 400);
  // Optional thousandths of a square are visual only. The integer tile remains
  // authoritative for map checks, 2D, interaction range and locked routes.
  const { offsetX = 0, offsetY = 0 } = body;
  if (![offsetX, offsetY].every(v => Number.isInteger(v) && Math.abs(v) < 500))
    return reply({ error: "Invalid player offset." }, 400);
  const member = await db
    .prepare("SELECT team FROM team_members WHERE user=?")
    .bind(u.id)
    .first();
  if (u.role !== "admin" && !member)
    return reply({ error: "Join a team before exploring." }, 403);
  const setting = await presenceSettings(db, config),
    now = Date.now(),
    fallback = config.presence?.visibility || "team";
  // Motion packets still pass through the same account, map and visibility filters.
  // Only a full heartbeat needs standings, challenges, notifications and chat.
  const motionOnly = body.motionOnly === true && body.emote === undefined;
  if (speaking && setting.visibility === "off")
    return reply({ error: "Nearby chat is off while players are hidden." }, 403);
  if (motionOnly && setting.visibility === "off") return reply({ positions: [] });
  const { social, crowned } = motionOnly || speaking
    ? {}
    : await presenceDetails({db, config, catalog, u, admin, member, now, themeRevision,
        links: body.nearbyChat === true && setting.visibility !== "off"});
  if (setting.visibility === "off")
    return reply({
      visibility: "off",
      players: [],
      truncated: false,
      ...social,
    });
  // A send can only use the last accepted position, never update it.
  if (!speaking) {
    // Only a boolean travels with movement. Refresh the typing lease at most
    // once per second while stationary, and clear it on the first idle poll.
    const typingAt = body.nearbyChat === true && body.typing === true ? now : 0;
    await db
      .prepare(
        `INSERT INTO player_presence(user,map,x,y,offset_x,offset_y,theme_revision,updated_at,typing_at)
         SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM team_members m JOIN teams t ON t.id=m.team WHERE m.user=? AND t.disabled=1)
         AND COALESCE((SELECT visibility FROM presence_settings WHERE id='active'),?)<>'off'
         ON CONFLICT(user) DO UPDATE SET map=excluded.map,x=excluded.x,y=excluded.y,offset_x=excluded.offset_x,
           offset_y=excluded.offset_y,theme_revision=excluded.theme_revision,updated_at=excluded.updated_at,typing_at=excluded.typing_at
         WHERE player_presence.map<>excluded.map OR player_presence.x<>excluded.x OR player_presence.y<>excluded.y
           OR player_presence.offset_x<>excluded.offset_x OR player_presence.offset_y<>excluded.offset_y
           OR player_presence.theme_revision<>excluded.theme_revision OR player_presence.updated_at<?
           OR (excluded.typing_at=0 AND player_presence.typing_at<>0)
           OR excluded.typing_at>=player_presence.typing_at+1000`,
      )
      .bind(
        u.id,
        body.map,
        body.x,
        body.y,
        offsetX,
        offsetY,
        themeRevision,
        now,
        typingAt,
        u.id,
        fallback,
        now - 9000,
      )
      .run();
    if (body.emote !== undefined) {
      await db.prepare(
        "INSERT INTO player_emotes(user,emoji,expires_at) SELECT user,?,? FROM player_presence WHERE user=? ON CONFLICT(user) DO UPDATE SET emoji=excluded.emoji,expires_at=excluded.expires_at",
      ).bind(body.emote, now + emoteDuration(body.emote), u.id).run();
    }
  }
  const yamlAdmins = config.accounts.users
    .filter((a) => a.role === "admin")
    .map((a) => a.username);
  // Look up personal mute overrides only for active speech. Motion polls can
  // run several times per second, so keep these lookups in the roster query.
  const labels = !speaking && !motionOnly && body.playerLabels === true;
  const chat = !speaking && body.nearbyChat === true;
  const rows = (
    await db
      .prepare(
        `SELECT p.user,p.x,p.y,p.offset_x,p.offset_y,s.username,s.hero,s.managed,s.role,s.provisioned,m.team,${labels ? "t.name AS team_name," : ""}e.emoji,e.expires_at
 ${chat ? `,c.text AS speech_text,c.created_at AS spoken_at,
    CASE WHEN s.muted=0 AND COALESCE(t.muted,0)=0 THEN p.typing_at END AS typing_at,
    CASE WHEN c.user IS NOT NULL OR p.typing_at>? THEN COALESCE(
      (SELECT muted FROM personal_chat_mutes WHERE user=? AND target=p.user),
      (SELECT mute_all FROM personal_chat_settings WHERE user=?),0) END AS personal_mute` : ""}
 FROM player_presence p JOIN students s ON s.id=p.user LEFT JOIN team_members m ON m.user=s.id LEFT JOIN teams t ON t.id=m.team LEFT JOIN player_emotes e ON e.user=p.user AND e.expires_at>?
 ${chat ? `LEFT JOIN player_speech c ON c.user=p.user AND c.map=p.map AND c.theme_revision=p.theme_revision
   AND c.created_at>? AND s.muted=0 AND COALESCE(t.muted,0)=0
   AND EXISTS(SELECT 1 FROM json_each(c.audience) WHERE value=?)` : ""}
 WHERE p.map=? AND p.theme_revision=? AND p.updated_at>? AND p.user<>? AND s.disabled=0 AND COALESCE(t.disabled,0)=0
 AND EXISTS(SELECT 1 FROM sessions WHERE sessions.user=s.id AND expires>?)
 AND (COALESCE((SELECT visibility FROM presence_settings WHERE id='active'),?)='all' OR (COALESCE((SELECT visibility FROM presence_settings WHERE id='active'),?)='team' AND (m.team=? OR ?=1 OR (s.managed=1 AND s.role='admin') OR (s.managed=0 AND s.username IN (${yamlAdmins.map(() => "?").join(",") || "NULL"})))))
 ORDER BY p.updated_at DESC,s.username LIMIT 101`,
      )
      .bind(
        ...(chat ? [now - TYPING_TTL_MS, u.id, u.id] : []),
        now,
        ...(chat ? [now - SPEECH_MS, u.id] : []),
        body.map,
        themeRevision,
        now - 20000,
        u.id,
        now,
        fallback,
        fallback,
        member?.team || "",
        +admin,
        ...yamlAdmins,
      )
      .all()
  ).results;
  const registrationOpen = (await registrationSettings(db, config)).allowRegistration;
  const visible = rows
    .filter((r) => {
      const cfg = config.accounts.users.find((a) => a.username === r.username);
      return (
        engine.reachable(body.map, r.x, r.y) &&
        (registrationOpen || cfg || r.provisioned) &&
        (r.team || (r.managed ? r.role : cfg?.role) === "admin")
      );
    })
    .slice(0, 100);
  const internal = r => admin || (member && member.team === r.team) ||
    (r.managed ? r.role === "admin" : yamlAdmins.includes(r.username));

  if (speaking) return sendSpeech({
    db, config, u, admin, engine, map: body.map, themeRevision, now, text,
    visibility: setting.visibility, visible, internal,
  });

  // Recheck range and permissions on both motion packets and full heartbeats.
  const speakers = visible.filter(r =>
    (r.speech_text || r.typing_at > now - TYPING_TTL_MS) && withinRange(body, r));
  if (speakers.length) {
    const features = social?.teamFeatures ?? await teamFeatures(db, config);
    for (const r of speakers) {
      if (r.personal_mute && canMuteOther(config, member?.team, r)) continue;
      if (!teamPolicy(features, internal(r)).messaging) continue;
      // A new message supersedes an outstanding typing heartbeat, even if
      // the sender's idle packet is still in flight.
      if (r.typing_at > now - TYPING_TTL_MS && r.typing_at > (r.spoken_at ?? 0))
        r.typingAt = r.typing_at;
      if (r.speech_text)
        r.speech = { id: r.spoken_at, text: r.speech_text, remainingMs: r.spoken_at + SPEECH_MS - now };
    }
  }
  const position = r => ({
    ...(r.speech ? { speech: r.speech } : {}),
    ...(r.typingAt ? { typingAt: r.typingAt } : {}),
    username: r.username, x: r.x, y: r.y,
    ...(r.offset_x || r.offset_y ? { offsetX: r.offset_x, offsetY: r.offset_y } : {}),
  });
  // Carry short-lived reactions with movement so nearby 3D clients see them
  // immediately. Addressed messages stay in the recipient-filtered heartbeat.
  const emote = r => ({ emoji: r.emoji, remainingMs: r.expires_at - now });
  if (motionOnly) return reply({ positions: visible.map(r => ({
    ...position(r),
    ...(isDanceEmote(r.emoji) ? { danceMs: r.expires_at - now, danceEmoji: r.emoji } :
      r.emoji ? { emote: emote(r) } : {}),
  })) });
  const players = visible.map((r) => {
    const teammate = !!member && r.team === member.team;
    const cfg = config.accounts.users.find((a) => a.username === r.username);
    return {
      ...position(r),
      ...(labels && teamPolicy(social.teamFeatures, internal(r)).messaging ? { chatId: r.user } : {}),
      role:
        (r.managed ? r.role : cfg?.role) === "admin" ? "admin" : "student",
      hero: r.managed ? r.hero : cfg?.hero || r.hero,
      teammate,
      team: r.team || null,
      ...(labels && r.team_name && teamPolicy(social.teamFeatures, admin || teammate).names
        ? { teamName: r.team_name } : {}),
      crowned: crowned(r.team, teammate),
      ...(r.emoji ? { emote: emote(r) } : {}),
    };
  });
  return reply({
    visibility: setting.visibility,
    players,
    truncated: rows.length > 100,
    ...social,
  });
}

function withinRange(origin, row) {
  return inEarshot(origin, { x: row.x, y: row.y, offsetX: row.offset_x, offsetY: row.offset_y });
}

async function sendSpeech({db, config, u, admin, engine, map, themeRevision, now, text, visibility, visible, internal}) {
  const sender = await db.prepare(`SELECT p.x,p.y,p.offset_x AS offsetX,p.offset_y AS offsetY,
    s.muted,t.muted AS team_muted FROM player_presence p JOIN students s ON s.id=p.user
    LEFT JOIN team_members m ON m.user=s.id LEFT JOIN teams t ON t.id=m.team
    WHERE p.user=? AND p.map=? AND p.theme_revision=? AND p.updated_at>? AND s.disabled=0 AND COALESCE(t.disabled,0)=0`)
    .bind(u.id, map, themeRevision, now - 20000).first();
  if (!sender || !engine.reachable(map, sender.x, sender.y))
    return reply({ error: "Wait for your location to update and try again." }, 409);
  if (sender.muted || sender.team_muted)
    return reply({ error: "Your account or team is muted." }, 403);
  const features = await teamFeatures(db, config);
  if (!features.messaging && (admin || visibility !== "all" || !features.everyone.messaging))
    return reply({ error: "Nearby chat is turned off." }, 403);
  // Freeze the audience so walking up later cannot reveal a conversation.
  const audience = visible.filter(r => withinRange(sender, r) && teamPolicy(features, internal(r)).messaging);
  await db.prepare("DELETE FROM player_speech WHERE created_at<=?").bind(now - SPEECH_MS).run();
  const result = await db.prepare(`INSERT INTO player_speech(user,map,theme_revision,text,audience,created_at)
    SELECT user,map,theme_revision,?,?,? FROM player_presence WHERE user=? AND map=? AND theme_revision=?
    ON CONFLICT(user) DO UPDATE SET map=excluded.map,theme_revision=excluded.theme_revision,
    text=excluded.text,audience=excluded.audience,created_at=excluded.created_at WHERE player_speech.created_at<=?`)
    .bind(text, JSON.stringify(audience.map(r => r.user)), now, u.id, map, themeRevision, now - 1500).run();
  if (!(result.meta?.changes ?? result.changes))
    return reply({ error: "Wait a moment before sending another message." }, 429);
  // Only the sender gets the visible endpoints. Personal mute rules remain private.
  return reply({ speech: { id: now, text, remainingMs: SPEECH_MS }, targets: audience.map(r => r.username) });
}

async function presenceDetails({db, config, catalog, u, admin, member, now, themeRevision, links}) {
  const features = await teamFeatures(db, config);
  const standings = features.scores || features.everyone.scores
    ? await sharedTeamStandings(db, config) : new Map();
  const leader = [...standings.values()].sort(compareTeams)[0];
  const crowned = (team, own) =>
    !!team && !!leader && leader.score > 0 && standings.has(team) &&
    compareTeams(standings.get(team), leader) === 0 &&
    teamPolicy(features, admin || own).scores;
  const counts = await sharedAggregate(db, "challenge-solve-counts", () => challengeSolveCounts(db, config));
  const currentCatalog = catalog ? await catalog() : {challenges:[],revision:0};
  const settings = await challengeSettings(db);
  const completions = await playerCompletions(db, u.id);
  const hints = await playerHints(db, u.id);
  const submitted = (await db.prepare(`SELECT DISTINCT challenge FROM written_responses WHERE user IN (${completionUsersSQL()}) ORDER BY challenge`).bind(u.id).all()).results.map(r => r.challenge);
  const milestones = await playerMilestones(db, u.id, completions.map(r => r.challenge));
  // A different team's solve (or a reset) must refresh open games too.
  const closed = admin ? [] : currentCatalog.challenges.flatMap((c, index) => limitReached(c, counts) ? [index] : []);
  const challengeSolves = visibleChallenges(currentCatalog.challenges, settings, admin, milestones)
    .filter(c => admin || !limitReached(c, counts)).map((c) => ({
    id: c.id, map: c.map, x: c.location.x, y: c.location.y,
    count: solveCount(c, counts),
  }));
  const social = {
    ...(await teamEmojiActivity(db, config, u, member?.team, features, now, admin, links)),
    notifications: await notificationStats(db,u),
    challengeSolves,
    gameRevision: `${themeRevision}:${currentCatalog.revision}:${settings.revision}:${[...milestones].join(",")}:${completions.map((r) => `${r.challenge}=${r.points}@${r.user}`).join(",")}:${JSON.stringify(hints.map(h => [h.challenge, h.hint, h.cost]))}:${JSON.stringify(submitted)}:${closed.join(",")}`,
    self: {
      teammate: !!member,
      crowned: crowned(member?.team, true),
      // A solve is shared, but only its original solver gets personal credit.
      personalScore: completions.reduce((sum, r) => r.user === u.id ? sum + r.points : sum, 0),
      ...(member && features.scores ? { teamScore: standings.get(member.team)?.score ?? 0 } : {}),
    },
    teamFeatures: features,
    ...(await messageStats(db, features, member?.team, u.id, admin, config)),
    scoreboard: await scoreboardSettings(db),
  };
  return {social, crowned};
}
