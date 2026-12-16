import { isPlayerEmote } from "../lib/player-emotes.mjs";
import { sharedAggregate } from './shared-cache.mjs';
import { chatClearedThrough } from './chat-history.mjs';
import { personalMuteContext, personalizeMessages } from './personal-mutes.mjs';
import { registrationSettings } from "./registration-settings.mjs";
import { teamRestriction } from "./team-actions.mjs";
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function teamFeatures(db, config) {
  const row = await db
    .prepare(
      "SELECT names,scores,messaging,everyone_names,everyone_scores,everyone_messaging,revision FROM team_social_settings WHERE id='active'",
    )
    .bind()
    .first();
  const defaults = config.teams?.features || {
    names: true,
    scores: true,
    messaging: true,
  };
  return row
    ? {
        names: !!row.names,
        scores: !!row.scores,
        messaging: !!row.messaging,
        everyone: {
          names: !!(row.everyone_names ?? row.names),
          scores: !!(row.everyone_scores ?? row.scores),
          messaging: !!(row.everyone_messaging ?? row.messaging),
        },
        revision: row.revision,
      }
    : {
        ...defaults,
        everyone: defaults.everyone || {
          names: defaults.names,
          scores: defaults.scores,
          messaging: defaults.messaging,
        },
        revision: 0,
      };
}
export const teamPolicy = (features, own) =>
  own ? features : features.everyone;
export const teamLabel = (team, features) =>
  features.names ? team.name : `Team #${team.id.slice(0, 8)}`;
export async function teamInbox(db, features, team, userId, admin, config) {
  return (await messageStats(db,features,team,userId,admin,config)).latestMessageAt;
}

export async function messageStats(db, features, team, userId, admin, config = {accounts:{users:[]}}) {
  const clearedThrough = await chatClearedThrough(db,userId);
  const loadReceived = () => team ? db.prepare(
    `SELECT sender_user,sender_team,recipient_user,COUNT(*) AS count,MAX(created_at) AS latest FROM team_messages WHERE created_at>? AND recipient_team=? AND ((?=1 AND (sender_team IS NULL OR sender_team=recipient_team)) OR (?=1 AND sender_team IS NOT NULL AND sender_team<>recipient_team)) GROUP BY sender_user,sender_team,recipient_user`
  ).bind(clearedThrough,team,+features.messaging,+features.everyone.messaging).all().then(r=>r.results) : Promise.resolve([]);
  const received = clearedThrough ? await loadReceived() : await sharedAggregate(db,JSON.stringify(["chat-received",team,features.messaging,features.everyone.messaging]),loadReceived);
  const loadInstructors = () => admin && features.messaging ? db.prepare(
    'SELECT sender_user,COUNT(*) AS count,MAX(created_at) AS latest FROM instructor_messages WHERE created_at>? GROUP BY sender_user'
  ).bind(clearedThrough).all().then(r=>r.results) : Promise.resolve([]);
  const instructors = !admin || !features.messaging ? [] : clearedThrough ? await loadInstructors() : await sharedAggregate(db,"chat-instructors",loadInstructors);
  const context = userId ? await personalMuteContext(db,config,userId,[...received,...instructors].map(m=>m.sender_user)) : null;
  const allowed = [...received.filter(m=>(m.recipient_user === null || m.recipient_user === userId) && m.sender_user !== (userId || null) && (m.sender_team === null || !context?.isMuted(m.sender_user))),...instructors.filter(m=>!context?.isMuted(m.sender_user))];
  return {receivedCount:allowed.reduce((sum,m)=>sum+m.count,0),latestMessageAt:Math.max(0,...allowed.map(m=>m.latest || 0))};
}
export function sharedTeamStandings(db, config) {
  return sharedAggregate(db, "team-standings", () => teamStandings(db, config));
}
export async function teamScores(db, config, includeDisabled = false) {
  const standings = await teamStandings(db, config, includeDisabled);
  return new Map([...standings].map(([id, row]) => [id, row.score]));
}

// Use the first visit to the current total, even if a later hint took the team
// below that score and they earned it back. Gifts are separate from hint spend.
function standing(events) {
  let earned = 0, gifted = 0, score = 0;
  const first = new Map();
  for (const {at, points, gift} of events.sort((a, b) => a.at - b.at)) {
    if (gift) gifted += points;
    else earned += points;
    score = Math.max(0, earned) + gifted;
    if (score > 0 && at && !first.has(score)) first.set(score, at);
  }
  return {score, reachedAt: first.get(score) ?? Infinity};
}

export function compareTeams(a, b) {
  return b.score - a.score || (a.reachedAt === b.reachedAt ? 0 : a.reachedAt - b.reachedAt);
}

export async function teamStandings(db, config, includeDisabled = false) {
  const registrationOpen = (await registrationSettings(db, config)).allowRegistration;
  const rows = (await db.prepare(`
    SELECT m.team,s.username,s.role,s.managed,s.provisioned,solved.challenge,
      COALESCE(solved.points,0) AS score, COALESCE(w.graded_at,a.first_correct) AS at
    FROM team_members m JOIN students s ON s.id=m.user
    LEFT JOIN solved ON solved.user=s.id
    LEFT JOIN written_responses w ON w.user=s.id AND w.challenge=solved.challenge
    LEFT JOIN (
      SELECT user,challenge,MIN(submitted_at) AS first_correct
      FROM answer_attempts WHERE correct=1 GROUP BY user,challenge
    ) a ON a.user=s.id AND a.challenge=solved.challenge
    WHERE s.disabled=0 ${includeDisabled ? '' : 'AND EXISTS(SELECT 1 FROM teams t WHERE t.id=m.team AND t.disabled=0)'}
  `).bind().all()).results;
  const awards = new Map(), eligibleMembers = new Set(), events = new Map();
  function record(team, at, points, gift = false) {
    if (!events.has(team)) events.set(team, []);
    if (points) events.get(team).push({at: at ?? 0, points, gift});
  }
  for (const r of rows) {
    const cfg = config.accounts.users.find(a => a.username === r.username);
    if ((r.managed ? r.role : cfg?.role || "student") !== "student" ||
        !(registrationOpen || cfg || r.provisioned)) continue;
    eligibleMembers.add(r.username);
    // Legacy duplicates contribute only the highest award, once per team.
    const key = JSON.stringify([r.team, r.challenge]);
    const previous = awards.get(key);
    if (!previous || r.score > previous.score ||
        (r.score === previous.score && (r.at ?? Infinity) < (previous.at ?? Infinity)))
      awards.set(key, r);
  }
  for (const r of awards.values()) record(r.team, r.at, r.score);
  const hints = (await db.prepare(`SELECT m.team,s.username,p.cost,p.purchased_at
    FROM purchased_hints p JOIN team_members m ON m.user=p.user JOIN students s ON s.id=p.user
    WHERE p.paid_upfront=1 AND p.cost>0`).bind().all()).results;
  for (const r of hints) {
    // Older purchases have no time. Deduct them before replaying dated awards.
    if (eligibleMembers.has(r.username)) record(r.team, r.purchased_at, -r.cost);
  }
  const gifts = (await db.prepare(`SELECT team,points,created_at FROM team_point_awards
    ${includeDisabled ? '' : 'WHERE EXISTS(SELECT 1 FROM teams t WHERE t.id=team_point_awards.team AND t.disabled=0)'}`).bind().all()).results;
  for (const gift of gifts) record(gift.team, gift.created_at, gift.points, true);
  return new Map([...events].map(([team, history]) => [team, standing(history)]));
}
export async function handleTeamSocial(
  req,
  { db, config, user, platformAdmin },
) {
  const u = await user(req),
    admin = platformAdmin || u?.role === "admin",
    url = new URL(req.url);
  if (!u && !admin) return reply({ error: "Sign in to view teams." }, 401);
  const features = await teamFeatures(db, config);
  if (url.pathname === "/api/admin/team-social") {
    if (!admin) return reply({ error: "Administrator access required." }, 403);
    if (req.method === "GET") return reply(features);
    if (req.method !== "POST")
      return reply({ error: "Method not allowed." }, 405);
    const body = await req.json();
    if (
      !["names", "scores", "messaging"].every(
        (k) => typeof body[k] === "boolean",
      ) ||
      !Number.isInteger(body.revision)
    )
      return reply(
        { error: "Provide each team feature and its revision." },
        400,
      );
    const everyone = body.everyone || {
      names: body.names,
      scores: body.scores,
      messaging: body.messaging,
    };
    if (
      !["names", "scores", "messaging"].every(
        (k) => typeof everyone[k] === "boolean",
      )
    )
      return reply({ error: "Provide each other-team feature." }, 400);
    if (body.revision !== features.revision)
      return reply(
        { error: "Team features changed. Reload before saving." },
        409,
      );
    const r = await db
      .prepare(
        "INSERT INTO team_social_settings(id,names,scores,messaging,everyone_names,everyone_scores,everyone_messaging,revision) VALUES('active',?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET names=excluded.names,scores=excluded.scores,messaging=excluded.messaging,everyone_names=excluded.everyone_names,everyone_scores=excluded.everyone_scores,everyone_messaging=excluded.everyone_messaging,revision=team_social_settings.revision+1 WHERE team_social_settings.revision=?",
      )
      .bind(
        +body.names,
        +body.scores,
        +body.messaging,
        +everyone.names,
        +everyone.scores,
        +everyone.messaging,
        body.revision,
      )
      .run();
    if (!(r.meta?.changes ?? r.changes))
      return reply(
        { error: "Another administrator saved first. Reload before saving." },
        409,
      );
    return reply(await teamFeatures(db, config));
  }
  const membership = u
      ? await db
          .prepare("SELECT team FROM team_members WHERE user=?")
          .bind(u.id)
          .first()
      : null,
    own = membership?.team || null;
  if (!admin && !own)
    return reply(
      { error: "Join a team to view team details and messages." },
      403,
    );
  const teamMuted = !admin && u ? !!(await teamRestriction(db,u.id))?.muted : false;
  const muted = teamMuted || !!(
    u &&
    (
      await db
        .prepare("SELECT muted FROM students WHERE id=?")
        .bind(u.id)
        .first()
    )?.muted
  );
  const instructorCard = {
    id: "instructors",
    label: admin ? "Instructor inbox" : "Instructors",
    members: 0,
    isYourTeam: false,
    canMessage: features.messaging && !admin && !muted,
    canReadMessages: features.messaging,
  };
  if (req.method === "POST") {
    if (muted)
      return reply(
        {
          error:
            teamMuted ? "Your team is muted by an administrator. You can still read messages." : "Your account is muted by an administrator. You can still read messages.",
        },
        403,
      );
    const body = await req.json();
    if (
      typeof body.team !== "string" ||
      typeof body.text !== "string" ||
      !body.text.trim() ||
      body.text.trim().length > 1000 ||
      typeof body.id !== "string" ||
      !/^[a-f0-9-]{36}$/.test(body.id)
    )
      return reply(
        { error: "Choose a team and write a message of 1–1000 characters." },
        400,
      );
    // A stale 3D team tab must never turn into an external team send.
    if (body.ownTeamOnly === true && (admin || body.team !== own || body.recipient !== undefined))
      return reply({ error: "Your team changed. Reload the game before sending." }, 409);
    let recipient = null;
    if (body.recipient !== undefined) {
      if (typeof body.recipient !== "string" || !/^[a-z0-9_-]{3,24}$/.test(body.recipient) || !isPlayerEmote(body.text.trim()) || body.team === "instructors")
        return reply({ error: "Choose a player and one of the supported emojis." }, 400);
      recipient = await db.prepare("SELECT s.id,s.username,m.team FROM students s JOIN team_members m ON m.user=s.id WHERE s.username=? AND s.disabled=0").bind(body.recipient).first();
      if (!recipient || recipient.team !== body.team || recipient.id === u?.id)
        return reply({ error: "This player or their team changed. Reopen their player card." }, 409);
    }
    const priorInstructor = await db
      .prepare("SELECT * FROM instructor_messages WHERE id=?")
      .bind(body.id)
      .first();
    if (body.team === "instructors") {
      if (admin)
        return reply({ error: "Choose a student team to reply to." }, 400);
      if (!features.messaging)
        return reply({ error: "Instructor messaging is turned off." }, 403);
      if (priorInstructor) {
        if (
          priorInstructor.sender_user !== u.id ||
          priorInstructor.team !== own ||
          priorInstructor.text !== body.text.trim()
        )
          return reply({ error: "Message reference is already in use." }, 409);
        return reply({ sent: true, id: body.id });
      }
      if (
        await db
          .prepare("SELECT id FROM team_messages WHERE id=?")
          .bind(body.id)
          .first()
      )
        return reply({ error: "Message reference is already in use." }, 409);
      const now = Date.now();
      const result = await db
        .prepare(
          `INSERT OR IGNORE INTO instructor_messages(id,sender_user,team,sender,text,created_at) SELECT ?,s.id,?,?,?,? FROM students s WHERE s.id=? AND s.muted=0 AND s.disabled=0 AND EXISTS(SELECT 1 FROM team_members m JOIN teams t ON t.id=m.team WHERE m.user=s.id AND m.team=? AND t.muted=0 AND t.disabled=0) AND COALESCE((SELECT messaging FROM team_social_settings WHERE id='active'),?)=1 AND (SELECT COUNT(*) FROM team_messages WHERE sender_user=s.id AND created_at>?)+(SELECT COUNT(*) FROM instructor_messages WHERE sender_user=s.id AND created_at>?)<5`,
        )
        .bind(
          body.id,
          own,
          u.username,
          body.text.trim(),
          now,
          u.id,
          own,
          +features.messaging,
          now - 60000,
          now - 60000,
        )
        .run();
      if (!(result.meta?.changes ?? result.changes)) {
        const saved = await db
          .prepare("SELECT * FROM instructor_messages WHERE id=?")
          .bind(body.id)
          .first();
        if (
          saved &&
          saved.sender_user === u.id &&
          saved.team === own &&
          saved.text === body.text.trim()
        )
          return reply({ sent: true, id: body.id });
        if (
          (
            await db
              .prepare("SELECT muted FROM students WHERE id=?")
              .bind(u.id)
              .first()
          )?.muted || (await teamRestriction(db,u.id))?.muted
        )
          return reply(
            { error: "Your account is muted by an administrator." },
            403,
          );
        return reply(
          {
            error:
              "Cannot send right now. Check your team and messaging permissions, or wait a minute before retrying.",
          },
          429,
        );
      }
      return reply({ sent: true, id: body.id });
    }
    if (priorInstructor)
      return reply({ error: "Message reference is already in use." }, 409);
    if ((await db.prepare('SELECT disabled FROM teams WHERE id=?').bind(body.team).first())?.disabled)
      return reply({error:'This team is disabled.'},403);
    const internal = admin || body.team === own;
    if (!teamPolicy(features, internal).messaging)
      return reply(
        {
          error: internal
            ? "Messaging within your team is turned off by your instructor."
            : "Messaging other teams is turned off by your instructor.",
        },
        403,
      );
    const existing = await db
      .prepare(
        "SELECT sender_user,sender_team,recipient_team,recipient_user,text FROM team_messages WHERE id=?",
      )
      .bind(body.id)
      .first();
    if (existing) {
      if (
        existing.sender_user !== (u?.id || null) ||
        existing.sender_team !== (admin ? null : own) ||
        existing.recipient_team !== body.team ||
        existing.recipient_user !== (recipient?.id || null) ||
        existing.text !== body.text.trim()
      )
        return reply({ error: "Message reference is already in use." }, 409);
      return reply({ sent: true, id: body.id });
    }
    const now = Date.now(),
      defaults = teamPolicy(features, internal).messaging;
    // Membership, features and recipients stay enforced for admins; only students are throttled.
    const r = await db
      .prepare(
        `INSERT OR IGNORE INTO team_messages(id,sender_user,sender_team,recipient_team,recipient_user,sender,text,created_at)
 SELECT ?,?,?,t.id,?,?,?,? FROM teams t WHERE t.id=? AND t.disabled=0
 AND (? IS NULL OR EXISTS(SELECT 1 FROM students target JOIN team_members recipient ON recipient.user=target.id WHERE target.id=? AND target.disabled=0 AND recipient.team=t.id))
 AND (CASE WHEN ?=1 THEN COALESCE((SELECT messaging FROM team_social_settings WHERE id='active'),?) ELSE COALESCE((SELECT everyone_messaging FROM team_social_settings WHERE id='active'),(SELECT messaging FROM team_social_settings WHERE id='active'),?) END)=1
 AND (?=1 OR EXISTS(SELECT 1 FROM team_members m JOIN teams source ON source.id=m.team WHERE m.user=? AND m.team=? AND source.muted=0 AND source.disabled=0))
 AND (?=1 OR (SELECT COUNT(*) FROM team_messages WHERE sender_user IS ? AND created_at>?)+(SELECT COUNT(*) FROM instructor_messages WHERE sender_user IS ? AND created_at>?)<5)
 AND (? IS NULL OR EXISTS(SELECT 1 FROM students WHERE id=? AND muted=0 AND disabled=0))`,
      )
      .bind(
        body.id,
        u?.id || null,
        admin ? null : own,
        recipient?.id || null,
        admin ? "Instructor" : u.username,
        body.text.trim(),
        now,
        body.team,
        recipient?.id || null,
        recipient?.id || null,
        +internal,
        +defaults,
        +defaults,
        +admin,
        u?.id || null,
        own,
        +admin,
        u?.id || null,
        now - 60000,
        u?.id || null,
        now - 60000,
        u?.id || null,
        u?.id || null,
      )
      .run();
    if (!(r.meta?.changes ?? r.changes)) {
      const saved = await db
        .prepare(
          "SELECT sender_user,sender_team,recipient_team,recipient_user,text FROM team_messages WHERE id=?",
        )
        .bind(body.id)
        .first();
      if (
        saved &&
        saved.sender_user === (u?.id || null) &&
        saved.sender_team === (admin ? null : own) &&
        saved.recipient_team === body.team &&
        saved.recipient_user === (recipient?.id || null) &&
        saved.text === body.text.trim()
      )
        return reply({ sent: true, id: body.id });
      if (
        !(await db
          .prepare("SELECT id FROM teams WHERE id=?")
          .bind(body.team)
          .first())
      )
        return reply(
          { error: "This team was disbanded. Choose another team." },
          404,
        );
      if (
        u &&
        (
          await db
            .prepare("SELECT muted FROM students WHERE id=?")
            .bind(u.id)
            .first()
        )?.muted || (!admin && u && (await teamRestriction(db,u.id))?.muted)
      )
        return reply(
          { error: "Your account is muted by an administrator." },
          403,
        );
      const latest = await teamFeatures(db, config);
      if (!teamPolicy(latest, internal).messaging)
        return reply(
          { error: "Team messaging is turned off by your instructor." },
          403,
        );
      if (
        !admin &&
        !(await db
          .prepare("SELECT team FROM team_members WHERE user=? AND team=?")
          .bind(u.id, own)
          .first())
      )
        return reply({ error: "Your team changed. Reload the game." }, 403);
      return reply(
        {
          error:
            "Please wait before sending another message. Each explorer can send five messages per minute.",
        },
        429,
      );
    }
    return reply({ sent: true, id: body.id });
  }
  if (req.method !== "GET") return reply({ error: "Method not allowed." }, 405);
  const clearedThrough = await chatClearedThrough(db,u?.id);
  const teams = (
    await db
      .prepare(
        `SELECT teams.id,teams.name,teams.disabled,COUNT(team_members.user) AS members FROM teams LEFT JOIN team_members ON teams.id=team_members.team ${admin ? '' : 'WHERE teams.disabled=0'} GROUP BY teams.id ORDER BY teams.name,teams.id`,
      )
      .bind()
      .all()
  ).results;
  const scores =
    features.scores || features.everyone.scores
      ? await teamScores(db, config)
      : new Map();
  const summary = (t) => {
    if (!t)
      return {
        id: "unavailable",
        label: "Team unavailable",
        members: 0,
        isYourTeam: false,
        canMessage: false,
        canReadMessages: false,
      };
    const policy = teamPolicy(features, admin || t.id === own);
    return {
      id: t.id,
      label: teamLabel(t, policy),
      members: t.members,
      isYourTeam: t.id === own,
      canMessage: policy.messaging && !muted && !t.disabled,
      canReadMessages:
        admin || t.id === own
          ? features.messaging || features.everyone.messaging
          : policy.messaging,
      ...(policy.names ? { name: t.name } : {}),
      ...(policy.scores ? { score: scores.get(t.id) || 0 } : {}),
    };
  };
  const selectedId = url.searchParams.get("team");
  if (!selectedId)
    return reply({
      features,
      ownTeam: own,
      teams: [...teams.map(summary), instructorCard],
      isAdmin: admin,
      muted,
      latestMessageAt: await teamInbox(db, features, own, u?.id, admin, config),
    });
  if (selectedId === "instructors") {
    let messages = [];
    if (features.messaging) {
      const incoming = (
        await db
          .prepare(
            `SELECT id,sender_user,team,sender,text,created_at FROM instructor_messages ${admin ? "" : "WHERE team=?"} ORDER BY created_at DESC,id DESC LIMIT 100`,
          )
          .bind(...(admin ? [] : [own]))
          .all()
      ).results;
      messages = incoming.map((m) => ({
        id: m.id,
        senderUser: m.sender_user,
        sender: m.sender,
        fromTeam: summary(teams.find((t) => t.id === m.team)),
        toTeam: instructorCard,
        text: m.text,
        createdAt: m.created_at,
        outgoing: !admin,
      }));
      if (!admin) {
        const replies = (
          await db
            .prepare(
              "SELECT id,sender_user,sender,text,created_at,(SELECT username FROM students WHERE id=recipient_user) AS to_user FROM team_messages WHERE recipient_team=? AND sender_team IS NULL AND (recipient_user IS NULL OR recipient_user=?) ORDER BY created_at DESC,id DESC LIMIT 100",
            )
            .bind(own,u?.id || null)
            .all()
        ).results;
        messages.push(
          ...replies.map((m) => ({
            id: m.id,
            senderUser: m.sender_user,
            sender: m.sender,
            fromTeam: null,
            toTeam: summary(teams.find((t) => t.id === own)),
            text: m.text,
            toUser: m.to_user || null,
            createdAt: m.created_at,
            outgoing: false,
          })),
        );
      }
      messages.sort(
        (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      );
      messages = messages.slice(-100);
    }
    return reply({
      features,
      ownTeam: own,
      team: instructorCard,
      messages: await personalizeMessages(db,config,u?.id,messages.filter(m=>m.createdAt>clearedThrough)),
      muted,
      isAdmin: admin,
      latestMessageAt: (await messageStats(db, features, own, u?.id, admin, config))
        .latestMessageAt,
    });
  }
  const selected = teams.find((t) => t.id === selectedId);
  if (!selected) return reply({ error: "This team was disbanded." }, 404);
  let messages = [];
  if (summary(selected).canReadMessages) {
    const phoneView = url.searchParams.get("view") === "conversation";
    const predicate = phoneView && admin
      ? "(recipient_team=? AND sender_team IS NULL)"
      : phoneView && selectedId === own
        ? "(sender_team=? AND recipient_team=?)"
        : admin
      ? "(recipient_team=? OR sender_team=?)"
      : selectedId === own
        ? "(recipient_team=? OR sender_team=?)"
        : "((sender_team=? AND recipient_team=?) OR (sender_team=? AND recipient_team=?))";
    const args = phoneView && admin
      ? [selectedId]
      : admin
      ? [selectedId, selectedId]
      : selectedId === own
        ? [own, own]
        : [own, selectedId, selectedId, own];
    const rows = (
      await db
        .prepare(
          `SELECT id,sender_user,sender_team,recipient_team,sender,text,created_at,(SELECT username FROM students WHERE id=recipient_user) AS to_user FROM team_messages WHERE ${predicate} AND (recipient_user IS NULL OR sender_user=? OR recipient_user=?) AND ((?=1 AND (sender_team IS NULL OR sender_team=recipient_team)) OR (?=1 AND sender_team IS NOT NULL AND sender_team<>recipient_team)) ORDER BY created_at DESC,id DESC LIMIT 100`,
        )
        .bind(...args, u?.id || null, u?.id || null, +features.messaging, +features.everyone.messaging)
        .all()
    ).results;
    if (admin && features.messaging) {
      const incoming = (
        await db
          .prepare(
            "SELECT id,sender_user,team AS sender_team,NULL AS recipient_team,sender,text,created_at FROM instructor_messages WHERE team=? ORDER BY created_at DESC,id DESC LIMIT 100",
          )
          .bind(selectedId)
          .all()
      ).results;
      rows.push(...incoming);
      rows.sort(
        (a, b) => b.created_at - a.created_at || b.id.localeCompare(a.id),
      );
      rows.splice(100);
    }
    messages = rows.reverse().map((m) => ({
      id: m.id,
      senderUser: m.sender_user,
      sender: m.sender,
      fromTeam: m.sender_team
        ? summary(teams.find((t) => t.id === m.sender_team))
        : null,
      toTeam: m.recipient_team
        ? summary(teams.find((t) => t.id === m.recipient_team))
        : instructorCard,
      text: m.text,
      toUser: m.to_user || null,
      createdAt: m.created_at,
      outgoing: admin ? m.sender_team === null : m.sender_team === own,
    }));
  }
  return reply({
    features,
    ownTeam: own,
    team: summary(selected),
    muted,
    isAdmin: admin,
    messages: await personalizeMessages(db,config,u?.id,messages.filter(m=>m.createdAt>clearedThrough)),
    latestMessageAt: await teamInbox(db, features, own, u?.id, admin, config),
  });
}
