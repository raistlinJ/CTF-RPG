import { challengeUnlocked } from "../lib/challenge-dependencies.mjs";
// Configured accounts can have a different role from the stored default until
// managed in the studio. Follow effectiveAccount when counting student awards.
export const configuredAdmins = config =>
  JSON.stringify(config.accounts.users.filter(u => u.role === "admin").map(u => u.username));
export const studentSQL = `u.role='student' AND (u.managed=1 OR u.username NOT IN (
  SELECT value FROM json_each(?) EXCEPT SELECT username FROM deleted_accounts
))`;
const studentCountSQL = `SELECT COUNT(*) AS n FROM solved s JOIN students u ON u.id=s.user
  WHERE s.challenge=? AND ${studentSQL}`;
export const solveAvailableSQL = `(${studentCountSQL}) < ?`;
export async function studentSolveCount(db, id, admins) {
  return (await db.prepare(studentCountSQL).bind(id, admins).first()).n;
}
export async function challengeSolveCounts(db, config) {
  const rows = (await db.prepare(`SELECT s.challenge, COUNT(*) AS total,
    SUM(CASE WHEN ${studentSQL} THEN 1 ELSE 0 END) AS students
    FROM solved s JOIN students u ON u.id=s.user GROUP BY s.challenge`).bind(configuredAdmins(config)).all()).results;
  return new Map(rows.map(row => [row.challenge, row]));
}
export const solveCount = (c, counts) => counts.get(c.id)?.[c.maxSolves ? "students" : "total"] ?? 0;
export const limitReached = (c, counts) => c.maxSolves > 0 && solveCount(c, counts) >= c.maxSolves;

// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
export async function challengeSettings(db) {
  return (await db.prepare("SELECT visibility,revision FROM challenge_settings WHERE id='active'").bind().first()) || { visibility: "all", revision: 0 };
}
export function visibleChallenges(challenges, settings, admin, solved = new Set()) {
  return admin ? challenges : settings.visibility === "admins" ? [] : challenges.filter(c => c.visibility !== "hidden" && challengeUnlocked(c, solved));
}
export async function handleChallengeSettings(req, {db, user, platformAdmin}) {
  const u = await user(req);
  if (!platformAdmin && u?.role !== "admin") return Response.json({error:"Administrator access required."}, {status:u ? 403 : 401});
  const reply = (body, status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
  if (req.method === "GET") return reply(await challengeSettings(db));
  if (req.method !== "POST") return reply({error:"Method not allowed."},405);
  const b = await req.json();
  if (!["admins","all"].includes(b.visibility) || !Number.isInteger(b.revision) || b.revision < 0) return reply({error:"Choose valid challenge visibility and revision."},400);
  const r = await db.prepare("INSERT INTO challenge_settings(id,visibility,revision) SELECT 'active',?,1 WHERE COALESCE((SELECT revision FROM challenge_settings WHERE id='active'),0)=? ON CONFLICT(id) DO UPDATE SET visibility=excluded.visibility,revision=challenge_settings.revision+1 WHERE challenge_settings.revision=?").bind(b.visibility,b.revision,b.revision).run();
  if (!(r.meta?.changes ?? r.changes)) return reply({error:"Challenge visibility changed. Reload before saving."},409);
  return reply(await challengeSettings(db));
}
