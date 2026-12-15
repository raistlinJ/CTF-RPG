import { giftTeamPoints, teamPointAwards } from "./team-points.mjs";
import { teamFeatures, teamLabel, teamPolicy, teamScores } from "./team-social.mjs";
import { passwordHash, equal } from "./passwords.mjs";
import { bulkTeamAction } from "./team-actions.mjs";
const validPassword = password =>
  typeof password === "string" && password.length >= 8 && password.length <= 128;
const passwordError = () => reply({ error: "Use a team password of 8–128 characters." }, 400);
const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
export async function teamState(db, config, u, admin = false) {
  const setting = await db
    .prepare("SELECT max_members FROM team_settings WHERE id='active'")
    .bind()
    .first();
  const teams = (
    await db
      .prepare(
        `SELECT teams.id,teams.name,teams.muted,teams.disabled,teams.revision,COUNT(team_members.user) AS members FROM teams LEFT JOIN team_members ON teams.id=team_members.team ${admin ? '' : 'WHERE teams.disabled=0'} GROUP BY teams.id ORDER BY teams.name`,
      )
      .bind()
      .all()
  ).results;
  const membership = u
    ? await db
        .prepare("SELECT team FROM team_members WHERE user=?")
        .bind(u.id)
        .first()
    : null;
  if (!admin) {
    const features = await teamFeatures(db, config);
    teams.forEach((t) => {
      t.name = teamLabel(t, teamPolicy(features, t.id === membership?.team));
    });
  }
  const ownTeam = teams.find((t) => t.id === membership?.team) || null;
  if (admin) {
    const scores = await teamScores(db, config, true);
    const awards = (await db.prepare("SELECT id,team,points,comment,awarded_by,created_at FROM team_point_awards ORDER BY created_at DESC,id").bind().all()).results;
    const byTeam = new Map();
    for (const a of awards) {
      if (!byTeam.has(a.team)) byTeam.set(a.team, []);
      byTeam.get(a.team).push(a);
    }
    for (const t of teams) {
      t.score = scores.get(t.id) || 0;
      t.pointAwards = byTeam.get(t.id) || [];
    }
  } else if (ownTeam) {
    ownTeam.pointAwards = await teamPointAwards(db, ownTeam.id);
  }
  return {
    maxMembers: setting?.max_members ?? config.teams?.maxMembers ?? 4,
    teams,
    team: ownTeam,
  };
}
export async function handleTeams(req, { db, config, user, platformAdmin }) {
  const path = new URL(req.url).pathname,
    u = await user(req),
    admin = platformAdmin || u?.role === "admin";
  if (path.startsWith("/api/admin/") && !admin)
    return reply({ error: "Administrator access required." }, 403);
  if (!u && !admin) return reply({ error: "Sign in to choose a team." }, 401);
  if (req.method === "GET") {
    const state = await teamState(db, config, u, admin);
    if (admin && path.startsWith("/api/admin/"))
      state.members = (
        await db
          .prepare(
            "SELECT team_members.team,students.username,students.disabled,students.muted FROM team_members JOIN students ON students.id=team_members.user ORDER BY students.username",
          )
          .bind()
          .all()
      ).results;
    return reply(state);
  }
  const body = await req.json();
  if (path === "/api/admin/teams") {
    if (req.method === "POST") {
      if (body.action === "set-password") {
        const { id, revision, password } = body;
        if (typeof id !== "string" || !id || !Number.isSafeInteger(revision) || revision < 0)
          return reply({ error: "Choose a team with its current revision." }, 400);
        if (!validPassword(password) || !password.trim() || /[\r\n]/.test(password))
          return passwordError();
        const salt = crypto.randomUUID();
        const hash = await passwordHash(password, salt);
        const result = await db.prepare(
          "UPDATE teams SET hash=?,salt=?,revision=revision+1 WHERE id=? AND revision=?",
        ).bind(hash, salt, id, revision).run();
        if (!(result.meta?.changes ?? result.changes))
          return reply({ error: "This team changed. Close this window and refresh teams before trying again." }, 409);
        return reply({ revision: revision + 1 });
      }
      if (['mute','unmute','disable','enable','delete'].includes(body.action)) {
        const result = await bulkTeamAction(db, body);
        if (result.error) return reply({error:result.error},result.status);
        return reply({...await teamState(db, config, u, true),updated:result.updated});
      }
      if (body.action === "gift") {
        const result = await giftTeamPoints(db, body, u?.username || "Platform admin");
        return reply(result.body, result.status);
      }
      if (
        !Number.isInteger(body.maxMembers) ||
        body.maxMembers < 1 ||
        body.maxMembers > 100
      )
        return reply({ error: "Choose a team limit from 1 to 100." }, 400);
      await db
        .prepare(
          "INSERT INTO team_settings(id,max_members) VALUES('active',?) ON CONFLICT(id) DO UPDATE SET max_members=excluded.max_members",
        )
        .bind(body.maxMembers)
        .run();
    } else if (req.method === "DELETE") {
      if (typeof body.id !== "string")
        return reply({ error: "Choose a team." }, 400);
      const t = await db.prepare('SELECT id,revision FROM teams WHERE id=?').bind(body.id).first();
      if (t) {
        const result = await bulkTeamAction(db, {action:'delete',teams:[t]});
        if (result.error) return reply({error:result.error},result.status);
      }
    } else return reply({ error: "Method not allowed." }, 405);
    return reply(await teamState(db, config, u, admin));
  }
  if (req.method !== "POST")
    return reply({ error: "Method not allowed." }, 405);
  if (!u || u.role === "admin")
    return reply({ error: "Teams are for student accounts." }, 403);
  if ((await teamState(db, config, u, admin)).team)
    return reply(
      { error: "You already belong to a team. Only an admin can disband it." },
      409,
    );
  if (!validPassword(body.password)) return passwordError();
  if (body.mode === "create") {
    if (
      typeof body.name !== "string" ||
      !body.name.trim() ||
      body.name.trim().length > 48 ||
      /[\x00-\x1f]/.test(body.name)
    )
      return reply({ error: "Use a team name of 1–48 characters." }, 400);
    const name = body.name.trim(),
      key = name.toLowerCase(),
      id = crypto.randomUUID(),
      salt = crypto.randomUUID(),
      hash = await passwordHash(body.password, salt);
    if (
      await db
        .prepare("SELECT id FROM teams WHERE name_key=?")
        .bind(key)
        .first()
    )
      return reply({ error: "That team name is already taken." }, 409);
    try {
      await db.batch([
        db
          .prepare(
            "INSERT INTO teams(id,name,name_key,hash,salt) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM team_members WHERE user=?)",
          )
          .bind(id, name, key, hash, salt, u.id),
        db
          .prepare(
            "INSERT INTO team_members(user,team) SELECT ?,id FROM teams WHERE id=?",
          )
          .bind(u.id, id),
      ]);
    } catch {
      return reply(
        { error: "Team creation changed while saving. Refresh and try again." },
        409,
      );
    }
  } else if (body.mode === "join") {
    if (typeof body.id !== "string")
      return reply({ error: "Choose a team." }, 400);
    const t = await db
      .prepare("SELECT * FROM teams WHERE id=?")
      .bind(body.id)
      .first();
    if (!t || !equal(await passwordHash(body.password, t.salt), t.hash))
      return reply({ error: "Team or password is incorrect." }, 401);
    if (t.disabled) return reply({error:"This team is disabled. Choose another team."},403);
    // Reject a join if the password changed while its hash was being checked.
    const r = await db
      .prepare(
        "INSERT INTO team_members(user,team) SELECT ?,id FROM teams WHERE id=? AND salt=? AND disabled=0 AND NOT EXISTS(SELECT 1 FROM team_members WHERE user=?) AND (SELECT COUNT(*) FROM team_members WHERE team=teams.id)<COALESCE((SELECT max_members FROM team_settings WHERE id='active'),?) ON CONFLICT(user) DO NOTHING",
      )
      .bind(u.id, t.id, t.salt, u.id, config.teams?.maxMembers ?? 4)
      .run();
    if (!(r.meta?.changes ?? r.changes))
      return reply(
        {
          error: "This team is full, its access changed, or you already joined a team.",
        },
        409,
      );
  } else return reply({ error: "Choose create or join." }, 400);
  return reply(await teamState(db, config, u, admin));
}
