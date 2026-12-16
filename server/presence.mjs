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
import { EMOTE_DURATION_MS, isDanceEmote, isPresenceEmote } from "../lib/player-emotes.mjs";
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
  if (body.emote !== undefined && !isPresenceEmote(body.emote))
    return reply({ error: "Choose a valid emoji reaction." }, 400);
  if (
    typeof body.map !== "string" ||
    !Number.isInteger(body.x) ||
    !Number.isInteger(body.y) ||
    !engine.reachable(body.map, body.x, body.y)
  )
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
  if (motionOnly && setting.visibility === "off") return reply({ positions: [] });
  const { social, crowned } = motionOnly
    ? {}
    : await presenceDetails({db, config, catalog, u, admin, member, now, themeRevision});
  if (setting.visibility === "off")
    return reply({
      visibility: "off",
      players: [],
      truncated: false,
      ...social,
    });
  // Keep one recent position per account; stationary explorers refresh less often.
  await db
    .prepare(
      "INSERT INTO player_presence(user,map,x,y,offset_x,offset_y,theme_revision,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM team_members m JOIN teams t ON t.id=m.team WHERE m.user=? AND t.disabled=1) AND COALESCE((SELECT visibility FROM presence_settings WHERE id='active'),?)<>'off' ON CONFLICT(user) DO UPDATE SET map=excluded.map,x=excluded.x,y=excluded.y,offset_x=excluded.offset_x,offset_y=excluded.offset_y,theme_revision=excluded.theme_revision,updated_at=excluded.updated_at WHERE player_presence.map<>excluded.map OR player_presence.x<>excluded.x OR player_presence.y<>excluded.y OR player_presence.offset_x<>excluded.offset_x OR player_presence.offset_y<>excluded.offset_y OR player_presence.theme_revision<>excluded.theme_revision OR player_presence.updated_at<?",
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
      u.id,
      fallback,
      now - 9000,
    )
    .run();
  if (body.emote !== undefined) {
    await db.prepare(
      "INSERT INTO player_emotes(user,emoji,expires_at) SELECT user,?,? FROM player_presence WHERE user=? ON CONFLICT(user) DO UPDATE SET emoji=excluded.emoji,expires_at=excluded.expires_at",
    ).bind(body.emote, now + EMOTE_DURATION_MS, u.id).run();
  }
  const yamlAdmins = config.accounts.users
    .filter((a) => a.role === "admin")
    .map((a) => a.username);
  // Team names belong to the 3D roster only, never to the fast motion packets.
  const labels = !motionOnly && body.playerLabels === true;
  const rows = (
    await db
      .prepare(
        `SELECT p.user,p.x,p.y,p.offset_x,p.offset_y,s.username,s.hero,s.managed,s.role,s.provisioned,m.team,${labels ? "t.name AS team_name," : ""}e.emoji,e.expires_at FROM player_presence p JOIN students s ON s.id=p.user LEFT JOIN team_members m ON m.user=s.id LEFT JOIN teams t ON t.id=m.team LEFT JOIN player_emotes e ON e.user=p.user AND e.expires_at>?
 WHERE p.map=? AND p.theme_revision=? AND p.updated_at>? AND p.user<>? AND s.disabled=0 AND COALESCE(t.disabled,0)=0
 AND EXISTS(SELECT 1 FROM sessions WHERE sessions.user=s.id AND expires>?)
 AND (COALESCE((SELECT visibility FROM presence_settings WHERE id='active'),?)='all' OR (COALESCE((SELECT visibility FROM presence_settings WHERE id='active'),?)='team' AND (m.team=? OR ?=1 OR (s.managed=1 AND s.role='admin') OR (s.managed=0 AND s.username IN (${yamlAdmins.map(() => "?").join(",") || "NULL"})))))
 ORDER BY p.updated_at DESC,s.username LIMIT 101`,
      )
      .bind(
        now,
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
  const position = r => ({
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

async function presenceDetails({db, config, catalog, u, admin, member, now, themeRevision}) {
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
    ...(await teamEmojiActivity(db, config, u, member?.team, features, now, admin)),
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
