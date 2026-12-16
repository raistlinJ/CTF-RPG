import { visibleDesigns } from "../lib/asset-design.mjs";
import { importBackup } from "./backup-import.mjs";
import { playerCompletions, sharedCompletionsSQL, unsolvedForTeamSQL, completionUsersSQL, sharedHintSpendSQL, expeditionBalanceSQL } from "./team-progress.mjs";
import { invalidateSharedCache } from './shared-cache.mjs';
import { bulkChallengeVisibility } from "./challenge-bulk.mjs";
import { playerMilestones } from "./progression.mjs";
import { solveCelebrationProgress } from "../lib/solve-celebrations.mjs";
import { handleEntityEmoji } from "./entity-emojis.mjs";
import { entityOutputReference, entityReference, entityUnlocked, validateProgressionDependencies } from "../lib/challenge-dependencies.mjs";
import { handleChallengeDependencies } from "./challenge-dependencies.mjs";
import { bulkUserAction } from "./user-actions.mjs";
import { registrationSettings, handleRegistrationSettings } from "./registration-settings.mjs";
import {handleCtfdImport} from "./ctfd-import.mjs";
import {handleNotifications} from "./notifications.mjs";
import { handleSubmissions } from "./submissions.mjs";
import { handleThemeAudio } from "./theme-audio.mjs";
import { handleThemeSounds } from "./theme-sounds.mjs";
import { handleThemeMedia } from "./theme-media.mjs";
import { handleChallengeVideoUpload } from "./challenge-videos.mjs";
import { handleChallengeFileUpload } from "./challenge-files.mjs";
import { byteRange } from "./byte-range.mjs";
import { inventoryState, accessibleMaps, unlockTransport } from "./inventory.mjs";
import { publicTheme, emptyInventory, rewardsAfterHints, normalizeIncantation } from "../lib/inventory.mjs";
import { hintAdjustedRewardsSQL, hintAdjustedRewardsBindings, hintRewardAvailabilitySQL, normalizedHintRewardCost, deferredHintCostSQL, playerHints } from "./hint-rewards.mjs";
import { challengeSettings, visibleChallenges, handleChallengeSettings, challengeSolveCounts, limitReached, solveAvailableSQL, solveCount, studentSolveCount, configuredAdmins } from "./challenge-visibility.mjs";
// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import {
  scoreboardSettings,
  handleSocialControls,
} from "./social-controls.mjs";
import {
  teamStandings,
  compareTeams,
  teamFeatures,
  teamLabel,
  teamPolicy,
} from "./team-social.mjs";
import { handleTeamSocial } from "./team-social.mjs";
import { handlePersonalMutes } from "./personal-mutes.mjs";
import { handleChatHistory, handleAdminChats } from "./chat-history.mjs";
import { handlePrivateMessages } from "./private-messages.mjs";
import { handleChatConversations } from "./chat-conversations.mjs";
import { handlePresence } from "./presence.mjs";
import { handleAdminWarp } from "./admin-warp.mjs";
import { spawnSchema, canSpawn, resolveSpawn } from "../lib/spawn.mjs";
import { updateMap } from "./maps.mjs";
import { handleReview, gradingCompatible } from "./review.mjs";
import { themePresets, presetCatalog } from "../lib/theme-presets.mjs";
import {
  activeTheme,
  exportPack,
  importPacks,
  readAsset,
  assetKeyPattern,
  assetTypes,
} from "./packs.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { challengeLocationAvailable, findChallengeLocation } from "../lib/challenge-placement.mjs";
import { publicEntity, resolveEntityDialogue, entityInInteractionRange } from "../lib/non-player-entities.mjs";
import { handleTeams } from "./teams.mjs";
import { teamRestriction } from "./team-actions.mjs";
import {
  passwordHash,
  equal,
  configuredCredentials,
  effectiveAccount,
} from "./passwords.mjs";
export { passwordHash } from "./passwords.mjs";
import { stringify } from "yaml";
import {
  normalize,
  publicConfig,
  parseChallenges,
  protectedAdminUsername,
} from "../lib/config-schema.mjs";
const usernamePattern = /^[a-zA-Z0-9_-]{3,24}$/;
const json = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
function createRequestApi({
  db,
  config,
  challenges,
  secureCookies = false,
  platformAdmin = false,
  exportBackup,
  theme,
  themeRevision = 0,
  assetStore,
  readBaseAsset,
}) {
  const tokenOf = (req) =>
    /quest_session=([^;]+)/.exec(req.headers.get("cookie") || "")?.[1];
  const sessionCookie = (token, maxAge = 604800) =>
    `quest_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies ? "; Secure" : ""}`;
  async function configuredAccount(name) {
    const deleted = await db.prepare("SELECT username FROM deleted_accounts WHERE username=?").bind(name).first();
    return deleted ? undefined : config.accounts.users.find(a => a.username === name);
  }
  async function user(req) {
    const token = tokenOf(req);
    if (!token) return null;
    const row = await db
      .prepare(
        "SELECT students.* FROM sessions JOIN students ON students.id=sessions.user WHERE token=? AND expires>?",
      )
      .bind(token, Date.now())
      .first();
    if (!row || row.disabled) return null;
    const cfg = await configuredAccount(row.username);
    if (!(await registrationSettings(db, config)).allowRegistration && !cfg && !row.provisioned)
      return null;
    const account = effectiveAccount(row, cfg, config);
    if (account.role !== "admin" && (await teamRestriction(db, account.id))?.disabled) return null;
    if (!config.characters.some((c) => c.id === account.hero)) return null;
    return {
      id: account.id,
      username: account.username,
      hero: account.hero,
      role: account.role,
      spawn: resolveSpawn(account.spawn, theme.world),
    };
  }
  async function accountList() {
    const rows = (
      await db
        .prepare(
          `SELECT students.*,teams.id AS team_id,teams.name AS team_name,${expeditionBalanceSQL("students.id")} AS score,(SELECT COUNT(*) FROM (${sharedCompletionsSQL("students.id")})) AS completed FROM students LEFT JOIN team_members ON team_members.user=students.id LEFT JOIN teams ON teams.id=team_members.team ORDER BY username`,
        )
        .bind()
        .all()
    ).results;
    const deleted = new Set((await db.prepare("SELECT username FROM deleted_accounts").bind().all()).results.map(a => a.username));
    const all = rows.map((row) => ({
      ...effectiveAccount(
        row,
        deleted.has(row.username) ? undefined : config.accounts.users.find((c) => c.username === row.username),
        config,
      ),
      team: row.team_id ? {id:row.team_id, name:row.team_name} : null,
      score: row.score,
      completed: row.completed,
    }));
    for (const cfg of config.accounts.users)
      if (!deleted.has(cfg.username) && !rows.some((r) => r.username === cfg.username))
        all.push({
          ...effectiveAccount(null, cfg, config),
          team: null,
          score: 0,
          completed: 0,
        });
    const protectedUsername = protectedAdminUsername(config);
    return all.map(a => ({...a, protected: a.username === protectedUsername})).sort((a, b) => a.username.localeCompare(b.username));
  }
  async function catalog() {
    const saved = await db
      .prepare(
        "SELECT payload,revision FROM challenge_catalog WHERE id='active'",
      )
      .bind()
      .first();
    return saved
      ? { challenges: JSON.parse(saved.payload), revision: saved.revision }
      : { challenges, revision: 0 };
  }
  async function gameState(userId, admin = false, startMap = theme.world.startMap) {
    const current = await catalog();
    const settings = await challengeSettings(db);
    const completions = await playerCompletions(db, userId);
    const { spent } = await db.prepare(`SELECT ${sharedHintSpendSQL()} AS spent`).bind(userId).first();
    const score = Math.max(0, completions.reduce((sum, r) => sum + r.points, 0) - spent);
    const { rewardsByChallenge, ...items } = await inventoryState(db, userId, theme);
    const maps = accessibleMaps(theme, items.unlockedTransports, startMap);
    const solvedIds = new Set(completions.map(r => r.challenge));
    const milestones = await playerMilestones(db, userId, [...solvedIds]);
    const counts = await challengeSolveCounts(db, config);
    const closed = new Set(admin ? [] : current.challenges.filter(c => limitReached(c, counts)).map(c => c.id));
    const expedition = admin ? current.challenges : settings.visibility === "admins" ? [] : current.challenges.filter(c => c.visibility !== "hidden" && (solvedIds.has(c.id) || !closed.has(c.id)));
    // Winners retain their journal, cutscenes and earned rewards, but no map marker.
    const challenges = visibleChallenges(current.challenges, settings, admin, milestones)
      .filter(c => admin || solvedIds.has(c.id) || (!closed.has(c.id) && maps.has(c.map)));

    const purchases = await playerHints(db, userId);
    const responses = (
      await db
        .prepare(`SELECT * FROM written_responses WHERE user IN (${completionUsersSQL()})`)
        .bind(userId)
        .all()
    ).results;
    const cutscenes = (await db.prepare("SELECT challenge,phase FROM challenge_cutscenes WHERE user=?").bind(userId).all()).results;
    const membership = await db.prepare("SELECT team FROM team_members WHERE user=?").bind(userId).first();
    const expeditionComplete = expedition.length > 0 && expedition.every(c => solvedIds.has(c.id));
    const state = {
      ...items,
      entities: (theme.world.entities || []).filter(e => admin || entityUnlocked(e, milestones) && maps.has(e.map)).map(publicEntity),
      activatedEntities: [...milestones].filter(id => id.startsWith("npe:") && !id.includes(":", 4)).map(id => id.slice(4)),
      expeditionComplete,
      celebrationProgress: solveCelebrationProgress(current.challenges, theme.world.entities, [...solvedIds], `${userId}:${membership?.team || "individual"}`, expeditionComplete, challenges.map(c => c.id)),
      challenges: challenges.map((c) => {
        const bought = purchases.filter((p) => p.challenge === c.id);
        const hintCost = bought.reduce((sum, p) => sum + p.cost, 0);
        const deferredCost = bought.reduce((sum, p) => sum + p.deferred_cost, 0);
        const award = completions.find((r) => r.challenge === c.id);
        const response = responses.find((r) => r.challenge === c.id && r.user === (award?.user || userId));
        const rewards = rewardsByChallenge[c.id] || (response ? JSON.parse(response.rewards_payload) : rewardsAfterHints(c.rewards || emptyInventory(), bought.map(p => JSON.parse(p.reward_cost))));
        return {
          id: c.id,
          solveCount: solveCount(c, counts),
          grading: response ? "manual" : c.grading || "automatic",
          submission: response
            ? {
                answer: response.answer,
                revision: response.revision,
                status: response.grade === null ? "pending" : "graded",
                feedback: response.feedback,
                grade: response.grade,
                submittedAt: response.submitted_at,
                gradedAt: response.graded_at,
              }
            : null,
          map: c.map,
          object: c.object,
          icon: c.icon,
          bossStyle: c.bossStyle,
          iconSize: c.iconSize,
          location: c.location,
          region: c.region,
          text: response?.question || c.text,
          answerRules: c.flagRules?.length ? "Per-flag case rules" : null,
          caseSensitive: c.caseSensitive,
          points: response?.max_points ?? c.points,
          remainingPoints: Math.max(
            0,
            (response?.max_points ?? c.points) -
              (response?.hint_cost ?? deferredCost),
          ),
          awardedPoints: award?.points ?? null,
          solvedByYou: award ? award.user === userId : null,
          hintCost,
          hintsLocked: !!award || responses.some(r => r.challenge === c.id),
          hints: c.hints.map((h) => {
            const purchased = bought.find((p) => p.hint === h.id);
            const rewardCost = purchased ? JSON.parse(purchased.reward_cost) : h.rewardCost || emptyInventory();
            const available = rewardCost.keys.every(k => rewards.keys.includes(k)) && rewardCost.incantations.every(p => rewards.incantations.some(r => normalizeIncantation(r) === normalizeIncantation(p)));
            return {
              id: h.id,
              label: h.label,
              cost: purchased?.cost ?? h.cost,
              rewardCost: { keys: rewardCost.keys, incantationCount: rewardCost.incantations.length },
              available,
              affordable: !!purchased || score >= h.cost,
              unlocked: !!purchased,
              ...(purchased ? { text: h.text } : {}),
            };
          }),
          downloads: c.downloads,
          discoveryVideo: c.discoveryVideo || null,
          solveVideo: award ? c.solveVideo || null : null,
          discoveryCutsceneSeen: cutscenes.some(r => r.challenge === c.id && r.phase === "discovery"),
          solveCutsceneSeen: cutscenes.some(r => r.challenge === c.id && r.phase === "solve"),
          rewards: { keys: rewards.keys, incantationCount: rewards.incantations.length },
        };
      }),
      discovered: (
        await db
          .prepare("SELECT challenge FROM discovered_challenges WHERE user=?")
          .bind(userId)
          .all()
      ).results.map((r) => r.challenge),
      solved: completions.map((r) => r.challenge),
      score,
    };
    if (closed.size) {
      state.archivedChallenges = state.challenges.filter(c => closed.has(c.id));
      state.challenges = state.challenges.filter(c => !closed.has(c.id));
    }
    if (theme.studio?.designs || theme.studio?.library) {
      const models = theme.studio.library?.bindings || {};
      state.designs = visibleDesigns(
        { ...theme.studio.designs, ...models },
        theme.characters, state.entities, state.challenges, state.activatedEntities,
      );
      for (const [key, model] of Object.entries(models)) {
        if (key.startsWith("prop:")) state.designs[key] = model;
      }
    }
    return state;
  }
  async function dispatch(req) {
    const path = new URL(req.url).pathname,
      method = req.method;
    if (
      !["GET", "HEAD"].includes(method) &&
      req.headers.get("origin") !== new URL(req.url).origin
    )
      return json({ error: "Invalid request origin." }, 403);
    if (path === "/api/admin/challenge-dependencies") return handleChallengeDependencies(req, {db, user, platformAdmin, catalog, theme, themeRevision});
    if (path === "/api/admin/challenge-visibility") return handleChallengeSettings(req, {db, user, platformAdmin});
    if (path === "/api/admin/challenge-videos") return handleChallengeVideoUpload(req, {user, platformAdmin, assetStore});
    if (path === "/api/admin/challenge-files") return handleChallengeFileUpload(req, {user, platformAdmin, assetStore});
    if (["/api/admin/mute", "/api/admin/scoreboard"].includes(path))
      return handleSocialControls(req, { db, user, platformAdmin });
    if (path === "/api/admin/warp")
      return handleAdminWarp(req, { db, config, user, platformAdmin, theme, themeRevision });
    if (["/api/presence", "/api/admin/presence"].includes(path))
      return handlePresence(req, {
        db,
        config,
        user,
        platformAdmin,
        theme,
        themeRevision,
        catalog,
      });
    if (["/api/team-social", "/api/admin/team-social"].includes(path))
      return handleTeamSocial(req, { db, config, user, platformAdmin });
    if (path === "/api/chat-history") return handleChatHistory(req,{db,user});
    if (path === "/api/private-messages") return handlePrivateMessages(req, { db, config, user, platformAdmin, themeRevision });
    if (path === "/api/chat-conversations") return handleChatConversations(req, { db, config, user, platformAdmin });
    if (path === "/api/admin/chats") return handleAdminChats(req,{db,user,platformAdmin});
    if (path === "/api/chat-mutes") return handlePersonalMutes(req,{db,config,user});
    if (["/api/teams", "/api/admin/teams"].includes(path))
      return handleTeams(req, { db, config, user, platformAdmin });
    if (path.startsWith("/api/assets/") && method === "GET") {
      const key = path.slice(12);
      if (!assetKeyPattern.test(key)) return json({ error: "Not found." }, 404);
      const bytes = await readAsset(path, assetStore, readBaseAsset);
      if (!bytes) return json({ error: "Not found." }, 404);
      const isVideo = /\.(mp4|webm)$/.test(key);
      const range = isVideo ? byteRange(req.headers.get("range"), bytes.length) : null;
      return new Response(range?.status === 416 ? null : range ? bytes.slice(range.start, range.end + 1) : bytes, {
        status: range?.status || 200,
        headers: {
          ...range?.headers,
          "Content-Type": assetTypes[key.split(".").pop()],
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": key.endsWith(".bin") ? "attachment" : "inline",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (path === "/api/admin/review")
      return handleReview(req, { db, user, platformAdmin, catalog, config });
    if (path === "/api/admin/maps") {
      const u = await user(req);
      if (!platformAdmin && u?.role !== "admin")
        return json({ error: "Administrator access required." }, u ? 403 : 401);
      if (method !== "POST") return json({ error: "Method not allowed." }, 405);
      const current = await catalog();
      try {
        return json(
          await updateMap(req, {
            db,
            config,
            theme,
            themeRevision,
            challenges: current.challenges,
            contentRevision: current.revision,
            store: assetStore,
            readBaseAsset,
          }),
        );
      } catch (e) {
        return json(
          {
            error:
              e.issues?.map((i) => i.message).join("; ") ||
              e.message ||
              "Map could not be saved.",
          },
          400,
        );
      }
    }
    if (path === "/api/admin/ctfd-import") return handleCtfdImport(req,{db,config,user,platformAdmin,assetStore,readBaseAsset,theme,themeRevision,catalog});
    if (["/api/notifications","/api/admin/notifications"].includes(path)) return handleNotifications(req,{db,config,user,platformAdmin});
    if (path === "/api/admin/submissions") return handleSubmissions(req,{db,user,platformAdmin});
    if (path === "/api/admin/theme-audio") return handleThemeAudio(req,{db, user, platformAdmin, theme, themeRevision, assetStore, readBaseAsset});
    if (path === "/api/admin/theme-sounds") return handleThemeSounds(req,{db, user, platformAdmin, theme, themeRevision, assetStore, readBaseAsset});
    if (path === "/api/admin/theme-media") return handleThemeMedia(req,{db, user, platformAdmin, theme, themeRevision, assetStore, readBaseAsset});
    if (path === "/api/admin/packs" || (path === "/api/admin/backup" && method === "POST")) {
      const u = await user(req);
      if (!platformAdmin && u?.role !== "admin")
        return json({ error: "Administrator access required." }, u ? 403 : 401);
      const current = await catalog(),
        kind = new URL(req.url).searchParams.get("kind");
      const protectedName = protectedAdminUsername(config);
      const canRestore = platformAdmin || !protectedName || protectedName === u?.username;
      const context = {
        db, config, theme, themeRevision, challenges: current.challenges,
        contentRevision: current.revision, store: assetStore,
      };
      if (path === "/api/admin/backup") {
        try {
          return json({ok:true, ...await importBackup(req, {
            ...context, canRestore, administrator: protectedName || u?.username,
          })});
        } catch (e) {
          return json({error:e.message || "Invalid backup."}, 400);
        }
      }
      if (method === "GET" && !kind)
        return json({
          theme,
          themeRevision,
          contentRevision: current.revision,
          canRestore,
          challengeCount: current.challenges.length,
          presets: presetCatalog(),
        });
      if (!["theme", "content", "game"].includes(kind))
        return json({ error: "Choose game, theme or content." }, 400);
      try {
        const presetId = new URL(req.url).searchParams.get("preset"),
          preset = presetId
            ? themePresets.find((p) => p.id === presetId)
            : null;
        if (presetId && (!preset || method !== "GET" || kind === "game"))
          return json({ error: "Unknown theme preset." }, 400);
        if (preset && (kind === "content" || new URL(req.url).searchParams.get("demo") === "true") && !preset.demoTheme)
          return json({ error: "This theme has no demo adventure." }, 400);
        if (method === "GET")
          return await exportPack(
            kind,
            { theme: preset ? (new URL(req.url).searchParams.get("demo") === "true" ? preset.demoTheme : preset.theme) : theme, challenges: preset?.challenges || current.challenges },
            assetStore,
            readBaseAsset,
          );
        if (method === "POST")
          return json({
            ok: true,
            ...(await importPacks(req, context, kind)),
          });
      } catch (e) {
        return json({ error: e.message || "Invalid pack." }, 400);
      }
      return json({ error: "Method not allowed." }, 405);
    }
    if (path === "/api/config" && method === "GET")
      return json({
        ...publicConfig(config),
        allowRegistration: (await registrationSettings(db, config)).allowRegistration,
        theme: { ...publicTheme(theme), world: { ...publicTheme(theme).world, entities: (theme.world.entities || []).filter(e => !e.dependsOn?.length).map(publicEntity) } },
        themeRevision,
        scoreboard: await scoreboardSettings(db),
      });
    if (path === "/api/auth" && method === "GET") {
      const u = await user(req);
      return json({ user: u, admin: platformAdmin || u?.role === "admin" });
    }
    if (path === "/api/auth" && method === "DELETE") {
      const token = tokenOf(req);
      if (token)
        await db
          .prepare("DELETE FROM sessions WHERE token=?")
          .bind(token)
          .run();
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
    }
    if (path === "/api/auth" && method === "POST") {
      const { username, password, hero, mode } = await req.json();
      if (
        typeof username !== "string" ||
        !usernamePattern.test(username) ||
        typeof password !== "string" ||
        password.length < 8 ||
        password.length > 128 ||
        !["login", "register"].includes(mode)
      )
        return json(
          {
            error:
              "Use a 3–24 character username and a password of 8–128 characters.",
          },
          400,
        );
      const name = username.toLowerCase(),
        configured = await configuredAccount(name);
      let account = await db
        .prepare("SELECT * FROM students WHERE username=?")
        .bind(name)
        .first();
      if (mode === "register") {
        if (!(await registrationSettings(db, config)).allowRegistration)
          return json(
            { error: "Sign in with the account your teacher provided." },
            403,
          );
        if (configured || account)
          return json(
            { error: "That username is already taken. Sign in instead." },
            409,
          );
        if (!config.characters.some((c) => c.id === hero))
          return json({ error: "Choose a hero." }, 400);
        const salt = crypto.randomUUID(),
          id = crypto.randomUUID();
        await db
          .prepare(
            "INSERT INTO students(id,username,hash,salt,hero) VALUES(?,?,?,?,?)",
          )
          .bind(id, name, await passwordHash(password, salt), salt, hero)
          .run();
        account = { id, username: name, hero };
      } else {
        if (account?.disabled)
          return json(
            { error: "This account is disabled. Contact your teacher." },
            403,
          );
        if (
          !(await registrationSettings(db, config)).allowRegistration &&
          !configured &&
          !account?.provisioned
        )
          return json({ error: "Username or password is incorrect." }, 401);
        if (account?.managed || !configured) {
          if (
            !account ||
            !equal(await passwordHash(password, account.salt), account.hash)
          )
            return json({ error: "Username or password is incorrect." }, 401);
        } else {
          const credentials = await configuredCredentials(configured, account);
          if (
            !equal(
              credentials.hash,
              await passwordHash(password, credentials.salt),
            )
          )
            return json({ error: "Username or password is incorrect." }, 401);
          const selected = configured.hero || account?.hero || hero;
          if (!config.characters.some((c) => c.id === selected))
            return json(
              { error: "Choose an available hero for your first sign-in." },
              400,
            );
          if (!account) {
            const id = crypto.randomUUID();
            const result = await db
              .prepare(
                "INSERT INTO students(id,username,hash,salt,hero) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM deleted_accounts WHERE username=?)",
              )
              .bind(id, name, credentials.hash, credentials.salt, selected, name)
              .run();
            if (!(result.meta?.changes ?? result.changes))
              return json({error:"This user was deleted. Contact your administrator."}, 401);
            account = { id, username: name, hero: selected };
          } else {
            const update = db
              .prepare("UPDATE students SET hash=?,salt=?,hero=? WHERE id=?")
              .bind(credentials.hash, credentials.salt, selected, account.id);
            if (account.hash !== credentials.hash)
              await db.batch([
                update,
                db
                  .prepare("DELETE FROM sessions WHERE user=?")
                  .bind(account.id),
              ]);
            else await update.run();
            account.hero = selected;
          }
        }
        if (account.hero_selected === 0) {
          const selected = hero ?? account.hero;
          if (!config.characters.some(c => c.id === selected))
            return json({ error: "Choose an available hero for your first sign-in." }, 400);
          await db.prepare("UPDATE students SET hero=?,hero_selected=1,revision=revision+CASE WHEN hero<>? THEN 1 ELSE 0 END WHERE id=? AND hero_selected=0").bind(selected, selected, account.id).run();
          account = await db.prepare("SELECT * FROM students WHERE id=?").bind(account.id).first();
        }
        if (!config.characters.some((c) => c.id === account.hero))
          return json(
            { error: "Your hero is unavailable. Contact your teacher." },
            409,
          );
      }
      const effective = effectiveAccount(account, configured, config);
      const accountRole = effective.role;
      if (accountRole !== "admin" && (await teamRestriction(db, account.id))?.disabled)
        return json({error:"Your team is disabled. Contact your teacher."},403);
      const token = crypto.randomUUID() + crypto.randomUUID();
      await db
        .prepare("DELETE FROM sessions WHERE expires<?")
        .bind(Date.now())
        .run();
      await db
        .prepare("INSERT INTO sessions(token,user,expires) VALUES(?,?,?)")
        .bind(token, account.id, Date.now() + 604800000)
        .run();
      return json(
        {
          user: {
            id: account.id,
            username: name,
            hero: account.hero,
            role: accountRole,
            spawn: resolveSpawn(effective.spawn, theme.world),
          },
          admin: platformAdmin || accountRole === "admin",
        },
        200,
        { "Set-Cookie": sessionCookie(token) },
      );
    }
    if (path === "/api/scoreboard" && method === "GET") {
      const u = await user(req);
      if (!u && !platformAdmin)
        return json({ error: "Sign in to see the scoreboard." }, 401);
      const settings = await scoreboardSettings(db);
      if (
        settings.visibility === "admins" &&
        !platformAdmin &&
        u?.role !== "admin"
      )
        return json(
          { error: "The scoreboard is available to administrators only." },
          403,
        );
      const admin = !!(platformAdmin || u?.role === "admin");
      const requestedMode = new URL(req.url).searchParams.get("mode");
      if (requestedMode && !["team", "individual"].includes(requestedMode))
        return json({ error: "Choose user or team scores." }, 400);
      const mode = admin ? requestedMode || settings.mode : "team";
      if (mode === "team") {
        const standings = await teamStandings(db, config),
          features = await teamFeatures(db, config);
        const own = u
          ? await db
              .prepare("SELECT team FROM team_members WHERE user=?")
              .bind(u.id)
              .first()
          : null;
        const teams = (
          await db
            .prepare("SELECT id,name FROM teams WHERE disabled=0 ORDER BY name")
            .bind()
            .all()
        ).results
          .map((t) => ({
            id: t.id,
            username: teamLabel(
              t,
              teamPolicy(
                features,
                platformAdmin || u?.role === "admin" || own?.team === t.id,
              ),
            ),
            ...standings.get(t.id) || { score: 0, reachedAt: Infinity },
            isYou: own?.team === t.id,
          }))
          .sort((a, b) => compareTeams(a, b) || a.username.localeCompare(b.username));
        let rank = 0;
        return json({
          mode: "team",
          admin,
          players: teams.map((t, i) => {
            if (!i || compareTeams(teams[i - 1], t)) rank = i + 1;
            return { id: t.id, username: t.username, score: t.score, isYou: t.isYou, rank };
          }),
        });
      }
      const disabledTeams = new Set((await db.prepare('SELECT id FROM teams WHERE disabled=1').bind().all()).results.map(t => t.id));
      const players = (await accountList())
        .filter((a) => a.role === "student" && !a.disabled && !disabledTeams.has(a.team?.id))
        .sort(
          (a, b) => b.score - a.score || a.username.localeCompare(b.username),
        );
      let rank = 0,
        lastScore;
      return json({
        mode: "individual",
        admin,
        players: players.map((a, i) => {
          if (a.score !== lastScore) {
            rank = i + 1;
            lastScore = a.score;
          }
          return {
            rank,
            username: a.username,
            hero: a.hero,
            score: a.score,
            completed: a.completed,
            isYou: u?.username === a.username,
          };
        }),
      });
    }
    if (path === "/api/admin/registration")
      return handleRegistrationSettings(req, { db, config, user, platformAdmin });
    if (path === "/api/admin/users") {
      const u = await user(req);
      if (!platformAdmin && u?.role !== "admin")
        return json(
          {
            error: u
              ? "Administrator access is required."
              : "Sign in as an administrator.",
          },
          u ? 403 : 401,
        );
      if (method === "GET")
        return json({
          users: await accountList(),
          registration: await registrationSettings(db, config),
          characters: config.characters,
          viewer: u?.username || null,
          theme,
          themeRevision,
        });
      if (method === "POST") {
        const body = await req.json();
        if (!body || typeof body !== "object" || Array.isArray(body)) return json({error:"Provide user details or a bulk action."}, 400);
        if (body.action !== undefined) return bulkUserAction(body, {db, config, viewer:u, accountList});
        const name =
            typeof body.username === "string"
              ? body.username.toLowerCase()
              : "";
        if (
          !usernamePattern.test(name) ||
          !["student", "admin"].includes(body.role) ||
          typeof body.disabled !== "boolean" ||
          (body.muted !== undefined && typeof body.muted !== "boolean") ||
          !config.characters.some((c) => c.id === body.hero) ||
          !Number.isInteger(body.revision)
        )
          return json(
            {
              error:
                "Provide a valid username, role, hero, status, and revision.",
            },
            400,
          );
        const row = await db
            .prepare("SELECT * FROM students WHERE username=?")
            .bind(name)
            .first(),
          cfg = await configuredAccount(name),
          exists = !!(row || cfg);
        if (exists !== !!body.editing)
          return json(
            {
              error: exists
                ? "That username already exists. Select it to edit."
                : "This account no longer exists. Reload users.",
            },
            409,
          );
        if ((row?.revision || 0) !== body.revision)
          return json(
            {
              error:
                "Another administrator changed this account. Reload users before saving.",
            },
            409,
          );
        if (name === protectedAdminUsername(config) && (body.disabled || body.role !== "admin"))
          return json({error:"The configured administrator cannot be disabled or demoted."},400);
        if (
          !platformAdmin &&
          u?.username === name &&
          (body.disabled || body.role !== "admin")
        )
          return json(
            { error: "You cannot disable or demote your own admin account." },
            400,
          );
        if (
          body.password !== undefined &&
          (typeof body.password !== "string" ||
            body.password.length < 8 ||
            body.password.length > 128)
        )
          return json(
            { error: "Passwords must contain 8–128 characters." },
            400,
          );
        if (!exists && !body.password)
          return json({ error: "A new account needs a password." }, 400);
        let spawn =
          row || cfg ? effectiveAccount(row, cfg, config).spawn : null;
        if (body.spawn !== undefined) {
          if (body.themeRevision !== themeRevision)
            return json(
              {
                error:
                  "The map changed. Reload users before assigning a starting position.",
              },
              409,
            );
          const parsed = spawnSchema.nullable().safeParse(body.spawn);
          if (
            !parsed.success ||
            (parsed.data &&
              !canSpawn(
                theme.world,
                parsed.data.map,
                parsed.data.location.x,
                parsed.data.location.y,
              ))
          )
            return json(
              {
                error:
                  "Choose a reachable starting tile, away from doors and transport tiles.",
              },
              400,
            );
          spawn = parsed.data;
        }
        const spawnJson = spawn ? JSON.stringify(spawn) : null;
        let credentials;
        if (body.password) {
          const salt = crypto.randomUUID();
          credentials = { salt, hash: await passwordHash(body.password, salt) };
        } else if (row?.managed || !cfg)
          credentials = { salt: row.salt, hash: row.hash };
        else credentials = await configuredCredentials(cfg, row);
        if (!row) {
          const id = crypto.randomUUID();
          const result = await db
            .prepare(
              "INSERT OR IGNORE INTO students(id,username,hash,salt,hero,role,disabled,spawn,muted,managed,provisioned,revision,hero_selected) SELECT ?,?,?,?,?,?,?,?,?,1,1,1,0 WHERE COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=? AND (?=0 OR NOT EXISTS(SELECT 1 FROM deleted_accounts WHERE username=?))",
            )
            .bind(
              id,
              name,
              credentials.hash,
              credentials.salt,
              body.hero,
              body.role,
              body.disabled ? 1 : 0,
              spawnJson,
              +(body.muted ?? false),
              themeRevision,
              +!!cfg,
              name,
            )
            .run();
          if (Number(result.meta?.changes ?? result.changes) !== 1)
            return json(
              {
                error:
                  "Another administrator created this username. Reload users.",
              },
              409,
            );
        } else {
          const update = db
            .prepare(
              "UPDATE students SET hash=?,salt=?,hero=?,role=?,disabled=?,spawn=?,muted=?,managed=1,provisioned=1,revision=revision+1 WHERE id=? AND revision=? AND COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=?",
            )
            .bind(
              credentials.hash,
              credentials.salt,
              body.hero,
              body.role,
              body.disabled ? 1 : 0,
              spawnJson,
              +(body.muted ?? !!row.muted),
              row.id,
              body.revision,
              themeRevision,
            );
          let result;
          if (body.password || body.disabled) {
            const results = await db.batch([
              update,
              db
                .prepare(
                  "DELETE FROM sessions WHERE user=? AND EXISTS(SELECT 1 FROM students WHERE id=? AND hash=? AND revision=?)",
                )
                .bind(row.id, row.id, credentials.hash, body.revision + 1),
            ]);
            result = results[0];
          } else result = await update.run();
          if (Number(result.meta?.changes ?? result.changes) !== 1)
            return json(
              { error: "Another administrator saved first. Reload users." },
              409,
            );
        }
        return json({
          users: await accountList(),
          characters: config.characters,
          viewer: u?.username || null,
          theme,
          themeRevision,
        });
      }
    }
    if (path === "/api/admin/backup" && method === "GET") {
      const u = await user(req);
      if (!platformAdmin && u?.role !== "admin")
        return json(
          {
            error: u
              ? "Administrator access is required."
              : "Sign in as an administrator.",
          },
          u ? 403 : 401,
        );
      if (!exportBackup)
        return json({ error: "Backup packaging is not available." }, 503);
      return exportBackup({
        includeStored: new URL(req.url).searchParams.get("includeStored") === "true",
        db,
        config,
        challenges,
        theme,
        assetStore,
        readBaseAsset,
      });
    }
    if (path === "/api/admin/challenges") {
      const u = await user(req);
      if (!platformAdmin && u?.role !== "admin")
        return json(
          {
            error: u
              ? "Administrator access is required."
              : "Sign in as an administrator.",
          },
          u ? 403 : 401,
        );
      const current = await catalog();
      if (method === "GET") {
        if (new URL(req.url).searchParams.get("format") === "yaml")
          return new Response(stringify({ challenges: current.challenges }), {
            headers: {
              "Content-Type": "application/yaml; charset=utf-8",
              "Content-Disposition": 'attachment; filename="challenges.yaml"',
              "Cache-Control": "no-store",
            },
          });
        const counts = await challengeSolveCounts(db, config);
        const studentSolves = Object.fromEntries(current.challenges.map(c => [c.id, counts.get(c.id)?.students ?? 0]));
        return json({ ...current, theme, themeRevision, studentSolves });
      }
      if (method === "POST") {
        const body = await req.json();
        const { revision } = body;
        let { challenge, editingId } = body;
        if (!Number.isInteger(revision) || revision !== current.revision)
          return json(
            {
              error:
                "Another administrator changed the challenges. Reload the saved version before saving again.",
            },
            409,
          );
        if (body.action === "bulk-visibility") return bulkChallengeVisibility(body, {db,current,themeRevision});
        if (body.action !== undefined) {
          if (body.action !== "move") return json({ error: "Unknown challenge action." }, 400);
          if (body.themeRevision !== themeRevision)
            return json({ error: "The maps changed. Reload the saved version before moving the challenge." }, 409);
          const selected = current.challenges.find(c => c.id === body.id);
          if (!selected) return json({ error: "This challenge no longer exists. Reload the saved version." }, 409);
          const world = createWorld(theme.world);
          if (!world.mapInfo(body.map)) return json({ error: "Choose an available map." }, 400);
          const location = body.location === undefined
            ? findChallengeLocation(world, current.challenges, body.map, selected.location, selected.id)
            : body.location;
          if (!location || !challengeLocationAvailable(world, current.challenges, body.map, location.x, location.y, selected.id))
            return json({ error: "Choose an unoccupied, reachable tile away from doors, walls, water, and furniture." }, 400);
          editingId = selected.id;
          challenge = { ...selected, map: body.map, location: { x: location.x, y: location.y } };
        }
        let validated;
        try {
          validated = parseChallenges(
            stringify({ challenges: [challenge] }),
            theme.world.maps.map((m) => m.id),
            false,
            [...current.challenges.map((c) => c.id), challenge?.id, ...(theme.world.entities || []).flatMap(e => [entityReference(e.id), ...e.nodes.filter(node => !node.choices.length).map(node => entityOutputReference(e.id, node.id))])],
          )[0];
        } catch (e) {
          return json(
            { error: e.issues?.map((i) => i.message).join("; ") || e.message },
            400,
          );
        }
        if (
          !challengeLocationAvailable(createWorld(theme.world), current.challenges,
            validated.map,
            validated.location.x,
            validated.location.y,
            editingId || validated.id,
            validated,
          )
        )
          return json(
            {
              error:
                "Choose reachable ground or floor, away from doors, walls, water, furniture, and non-player entities.",
            },
            400,
          );
        if (editingId !== undefined && editingId !== validated.id)
          return json(
            { error: "An existing challenge ID cannot be changed." },
            400,
          );
        const exists = current.challenges.some((c) => c.id === validated.id);
        if (editingId && !exists)
          return json(
            {
              error:
                "This challenge no longer exists. Reload the saved version.",
            },
            409,
          );
        if (!editingId && exists)
          return json(
            { error: "That challenge already exists. Select it to edit." },
            409,
          );
        const updated = exists
          ? current.challenges.map((c) =>
              c.id === validated.id ? validated : c,
            )
          : [...current.challenges, validated];
        try {
          parseChallenges(
            stringify({ challenges: updated }),
            theme.world.maps.map((m) => m.id),
          );
          validateProgressionDependencies(updated, theme.world.entities || []);
          await gradingCompatible(db, current.challenges, updated);
        } catch (e) {
          return json({ error: e.message }, 400);
        }
        const payload = JSON.stringify(updated);
        if (new TextEncoder().encode(payload).byteLength > 1500000)
          return json(
            {
              error:
                "The challenge set exceeds the 1.5 MB limit. Shorten challenge or hint text.",
            },
            400,
          );
        const result =
          current.revision === 0
            ? await db
                .prepare(
                  "INSERT OR IGNORE INTO challenge_catalog(id,payload,revision) SELECT 'active',?,1 WHERE COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=?",
                )
                .bind(payload, themeRevision)
                .run()
            : await db
                .prepare(
                  "UPDATE challenge_catalog SET payload=?,revision=revision+1 WHERE id='active' AND revision=? AND COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=?",
                )
                .bind(payload, revision, themeRevision)
                .run();
        if (Number(result.meta?.changes ?? result.changes) !== 1)
          return json(
            {
              error:
                "Another administrator saved first. Reload the saved version before saving again.",
            },
            409,
          );
        return json({ challenges: updated, revision: revision + 1 });
      }
    }
    if (path === "/api/game") {
      const u = await user(req);
      if (!u) return json({ error: "Sign in to play." }, 401);
      const admin = platformAdmin || u.role === "admin";
      if (method === "GET") return json(await gameState(u.id, admin, u.spawn.map));
      if (method === "POST") {
        const body = await req.json();
        const { id, answer, action, hintId, revision, phase, replay, phrase } = body;
        if (action === "entity-emoji") return handleEntityEmoji(body, {db,user:u,admin,theme,themeRevision,catalog,gameState});
        if (action === "entity-dialogue") {
          if (body.themeRevision !== themeRevision) return json({ error: "The characters changed. Close this conversation and refresh the game." }, 409);
          const entity = (theme.world.entities || []).find(e => e.id === id);
          if (!entity) return json({ error: "This character is unavailable." }, 404);
          const items = await inventoryState(db, u.id, theme);
          if (!admin && !accessibleMaps(theme, items.unlockedTransports, u.spawn.map).has(entity.map))
            return json({ error: "Unlock a route to this map before speaking with its characters." }, 403);
          if (!entityInInteractionRange(entity, body.map, body.x, body.y) || !createWorld(theme.world).reachable(body.map, body.x, body.y))
            return json({ error: entity.invisible ? "Stand on this hidden character's exact tile and Search to interact." : "Move within one tile of this character and Search nearby to speak." }, 400);
          const choices = body.choices ?? [];
          if (!Array.isArray(choices) || choices.length > 100 || choices.some(c => typeof c !== "string" || c.length > 80))
            return json({ error: "Restart this conversation to continue." }, 400);
          const current = await catalog();
          const solved = await playerCompletions(db, u.id);
          const milestones = await playerMilestones(db, u.id, solved.map(r => r.challenge));
          if (!admin && !entityUnlocked(entity, milestones)) return json({ error: "This character is unavailable." }, 404);
          const restartable = entity.restartable !== false;
          const session = body.session;
          if (!admin && !restartable && (typeof session !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(session)))
            return json({ error: "Open this conversation again to continue." }, 400);
          const progress = admin ? null : await db.prepare("SELECT session,node,text,path,completed FROM entity_dialogue_progress WHERE user=? AND entity=?").bind(u.id, entity.id).first();
          if (!admin && !restartable && progress && (progress.session !== session || progress.completed))
            return json({ entity: publicEntity(entity), dialogue: { id: progress.node, text: progress.text, choices: [] }, themeRevision, game: await gameState(u.id, admin, u.spawn.map) });
          if (!admin && !restartable) {
            if (!progress && choices.length) return json({ error: "Start this conversation at its first dialogue." }, 400);
            if (progress) {
              const previous = JSON.parse(progress.path);
              const same = JSON.stringify(choices) === progress.path;
              const next = choices.length === previous.length + 1 && previous.every((choice, index) => choices[index] === choice);
              if (!same && !next) return json({ error: "This one-time conversation cannot be restarted." }, 400);
            }
          }
          let dialogue;
          try { dialogue = resolveEntityDialogue(entity, choices); }
          catch (e) { return json({ error: e.message }, 400); }
          const gate = "COALESCE((SELECT revision FROM challenge_catalog WHERE id='active'),0)=? AND COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=?";
          if (!admin) await db.prepare(`INSERT OR IGNORE INTO entity_activations(user,entity) SELECT ?,? WHERE ${gate}`).bind(u.id, entity.id, current.revision, themeRevision).run();
          if (!admin && !restartable && !progress) {
            const saved = await db.prepare(`INSERT OR IGNORE INTO entity_dialogue_progress(user,entity,session,node,text,path,completed) SELECT ?,?,?,?,?,?,? WHERE ${gate}`).bind(u.id, entity.id, session, dialogue.id, dialogue.text, JSON.stringify(choices), +(dialogue.choices.length === 0), current.revision, themeRevision).run();
            if (!saved.meta.changes) return json({ error: "Conversation changed. Reopen it to continue." }, 409);
          } else if (!admin && !restartable && progress && JSON.stringify(choices) !== progress.path) {
            const saved = await db.prepare(`UPDATE entity_dialogue_progress SET node=?,text=?,path=?,completed=? WHERE user=? AND entity=? AND session=? AND path=? AND ${gate}`).bind(dialogue.id, dialogue.text, JSON.stringify(choices), +(dialogue.choices.length === 0), u.id, entity.id, session, progress.path, current.revision, themeRevision).run();
            if (!saved.meta.changes) return json({ error: "Conversation changed. Reopen it to continue." }, 409);
          } else if (!admin && restartable && !dialogue.choices.length) {
            await db.prepare(`INSERT OR REPLACE INTO entity_dialogue_progress(user,entity,session,node,text,path,completed) SELECT ?,?,?,?,?,?,1 WHERE ${gate}`).bind(u.id, entity.id, "", dialogue.id, dialogue.text, JSON.stringify(choices), current.revision, themeRevision).run();
          }
          if (!admin && !dialogue.choices.length)
            await db.prepare(`INSERT OR IGNORE INTO entity_dialogue_outputs(user,entity,node) SELECT ?,?,? WHERE ${gate}`).bind(u.id, entity.id, dialogue.id, current.revision, themeRevision).run();
          if (!(await db.prepare(`SELECT ${gate} AS valid`).bind(current.revision, themeRevision).first())?.valid)
            return json({ error: "Dependencies changed. Refresh before continuing." }, 409);
          return json({ entity: publicEntity(entity), dialogue, themeRevision, game: await gameState(u.id, admin, u.spawn.map) });
        }
        if (action === "unlock-transport") {
          const result = await unlockTransport(db,u.id,theme,themeRevision,id,phrase);
          if (result.error) return json({error:result.error},result.status);
          return json(await gameState(u.id,admin,u.spawn.map));
        }
        const current = await catalog();
        const { challenges } = current;
        const settings = await challengeSettings(db);
        const completions = await playerCompletions(db, u.id);
        const c = visibleChallenges(challenges, settings, admin, await playerMilestones(db, u.id, completions.map((r) => r.challenge))).find((c) => c.id === id);
        if (!c) return json({ error: "Unknown challenge." }, 400);
        const items = await inventoryState(db,u.id,theme);
        if (!admin && !accessibleMaps(theme,items.unlockedTransports,u.spawn.map).has(c.map) && !completions.some(r => r.challenge === c.id)) return json({error:"Unlock a route to this map before opening its challenges."},403);
        const reviewing = completions.some(r => r.challenge === c.id) &&
          ["review-answer", "cutscene", "discover"].includes(action);
        const limited = !admin && !reviewing && c.maxSolves > 0;
        const admins = limited ? configuredAdmins(config) : null;
        if (limited && await studentSolveCount(db, c.id, admins) >= c.maxSolves)
          return json({error: "This challenge has reached its solve limit."}, 409);
        if (action === "review-answer") {
          // Reveal the recorded answer for this team completion, never accepted flags.
          const review = await db.prepare(`SELECT COALESCE(
            (SELECT answer FROM written_responses WHERE user=solved.user AND challenge=solved.challenge AND grade IS NOT NULL),
            (SELECT answer FROM answer_attempts WHERE user=solved.user AND challenge=solved.challenge AND correct=1 ORDER BY submitted_at,id LIMIT 1)
          ) AS answer FROM (${sharedCompletionsSQL()}) solved WHERE challenge=?`).bind(u.id,c.id).first();
          if (!review) return json({error:"Solve this challenge before reviewing your answer."},403);
          return json({answer:review.answer});
        }
        // Catalog and visibility revisions guard writes against a graph changed mid-request.
        const revisionGate = "COALESCE((SELECT revision FROM challenge_catalog WHERE id='active'),0)=? AND COALESCE((SELECT revision FROM challenge_settings WHERE id='active'),0)=? AND COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=?";
        const revisions = [current.revision, settings.revision, themeRevision];
        // Check again inside each write. Two teams can read the last open slot at once.
        const gate = limited ? `${revisionGate} AND ${solveAvailableSQL}` : revisionGate;
        const versions = limited ? [...revisions, c.id, admins, c.maxSolves] : revisions;
        const changed = () => json({ error: "Challenges changed. Refresh before continuing." }, 409);
        if (action === "cutscene") {
          if (!["discovery", "solve"].includes(phase) || (replay !== undefined && typeof replay !== "boolean")) return json({error:"Choose a discovery or solve cutscene."},400);
          const solved = completions.some(r => r.challenge === c.id);
          const discovered = await db.prepare("SELECT challenge FROM discovered_challenges WHERE user=? AND challenge=?").bind(u.id,c.id).first();
          if (phase === "solve" ? !solved : !discovered && !solved) return json({error:"This cutscene is not unlocked yet."},403);
          const url = phase === "discovery" ? c.discoveryVideo : c.solveVideo;
          if (!url) return json({play:false});
          if (replay) return json({play:true,url});
          const result = await db.prepare(`INSERT OR IGNORE INTO challenge_cutscenes(user,challenge,phase) SELECT ?,?,? WHERE ${gate}`).bind(u.id,c.id,phase,...versions).run();
          if (!(await db.prepare(`SELECT ${gate} AS valid`).bind(...versions).first())?.valid) return changed();
          return json({play:!!(result.meta?.changes ?? result.changes),url});
        }
        if (action === "discover") {
          const discovered = await db
            .prepare(`INSERT OR IGNORE INTO discovered_challenges(user,challenge) SELECT ?,? WHERE ${gate}`)
            .bind(u.id, c.id, ...versions)
            .run();
          if (!(discovered.meta?.changes ?? discovered.changes) && !(await db.prepare(`SELECT ${gate} AS valid`).bind(...versions).first())?.valid) return changed();
          return json(await gameState(u.id, admin, u.spawn.map));
        }
        if (action === "hint") {
          const hint = c.hints.find((h) => h.id === hintId);
          if (!hint) return json({ error: "Unknown hint." }, 400);
          const rewardCost = JSON.stringify(normalizedHintRewardCost(hint.rewardCost));
          // One atomic statement prevents duplicate charges, shared-reward double spending, and purchase/solve races.
          await db
            .prepare(
              `INSERT OR IGNORE INTO purchased_hints(user,challenge,hint,cost,reward_cost,paid_upfront,purchased_at)
            SELECT ?,?,?,?,?,1,? WHERE ${unsolvedForTeamSQL} AND NOT EXISTS(SELECT 1 FROM written_responses WHERE user IN (${completionUsersSQL()}) AND challenge=?) AND NOT EXISTS(SELECT 1 FROM purchased_hints WHERE user IN (${completionUsersSQL()}) AND challenge=? AND hint=?) AND ${hintRewardAvailabilitySQL} AND ${expeditionBalanceSQL()}>=? AND ${gate}`,
            )
            .bind(u.id, c.id, hint.id, hint.cost, rewardCost, Date.now(), u.id, c.id, u.id, c.id, u.id, c.id, hint.id, u.id, c.id, rewardCost, u.id, c.id, rewardCost, u.id, u.id, hint.cost, ...versions)
            .run();
          if (!(await db.prepare(`SELECT ${gate} AS valid`).bind(...versions).first())?.valid) return changed();
          const purchase = await db
            .prepare(
              `SELECT cost FROM purchased_hints WHERE user IN (${completionUsersSQL()}) AND challenge=? AND hint=?`,
            )
            .bind(u.id, c.id, hint.id)
            .first();
          if (!purchase) {
            const { balance } = await db.prepare(`SELECT ${expeditionBalanceSQL()} AS balance`).bind(u.id, u.id).first();
            if (balance < hint.cost) return json({ error: `This hint costs ${hint.cost} ${hint.cost === 1 ? "point" : "points"}. You have ${balance} available.` }, 409);
            return json(
              {
                error:
                  "This hint cannot be purchased: an answer is submitted or complete, or a required reward was used for another hint.",
              },
              409,
            );
          }
          return json({ ...(await gameState(u.id, admin, u.spawn.map)), unlockedHint: hint.id });
        }
        if (action !== undefined && action !== "answer")
          return json({ error: "Unknown action." }, 400);
        if (c.grading === "manual") {
          if (
            typeof answer !== "string" ||
            !answer.trim() ||
            answer.length > 20000 ||
            !Number.isInteger(revision) ||
            revision < 0
          )
            return json(
              { error: "Write an answer of 1–20,000 characters." },
              400,
            );
          const r = await db
            .prepare(
              `INSERT INTO written_responses(user,challenge,answer,question,object,max_points,rewards_payload,hint_cost,submitted_at,submitted_team,revision)
            SELECT ?,?,?,?,?,?,${hintAdjustedRewardsSQL},${deferredHintCostSQL},?,COALESCE((SELECT t.name FROM team_members m JOIN teams t ON t.id=m.team WHERE m.user=?),''),1 WHERE ${unsolvedForTeamSQL} AND COALESCE((SELECT revision FROM written_responses WHERE user=? AND challenge=?),0)=? AND ${gate}
            ON CONFLICT(user,challenge) DO UPDATE SET answer=excluded.answer,submitted_at=excluded.submitted_at,submitted_team=excluded.submitted_team,revision=written_responses.revision+1 WHERE written_responses.grade IS NULL AND written_responses.revision=?`,
            )
            .bind(
              u.id,
              c.id,
              answer.trim(),
              c.text,
              c.object,
              c.points,
              ...hintAdjustedRewardsBindings(c.rewards, u.id, c.id),
              u.id,
              c.id,
              Date.now(),
              u.id,
              u.id,
              c.id,
              u.id,
              c.id,
              revision,
              ...versions,
              revision,
            )
            .run();
          if (!(r.meta?.changes ?? r.changes))
            return json(
              {
                error:
                  "Your answer changed or has already been graded. Refresh before submitting again.",
              },
              409,
            );
          return json({ submitted: true, ...(await gameState(u.id, admin, u.spawn.map)) });
        }
        if (typeof answer !== "string" || answer.length > 500)
          return json({ error: "Invalid answer." }, 400);
        const correct = c.flagRules?.length ? c.flagRules.some(rule=>rule.caseSensitive ? answer === rule.value : answer.toLowerCase() === rule.value.toLowerCase()) : c.flags.some(flag=>normalize(flag,c.caseSensitive)===normalize(answer,c.caseSensitive));
        const attempt = db.prepare(`INSERT INTO answer_attempts(id,user,challenge,answer,question,object,correct,submitted_team,submitted_at)
          SELECT ?,?,?,?,?,?,?,COALESCE((SELECT t.name FROM team_members m JOIN teams t ON t.id=m.team WHERE m.user=?),''),? WHERE ${gate}`)
          .bind(crypto.randomUUID(),u.id,c.id,answer,c.text,c.object,+correct,u.id,Date.now(),...versions);
        if (!correct) { const result = await attempt.run(); if (!(result.meta?.changes ?? result.changes)) return changed(); return json({correct:false}); }
        // Record the attempt and award points together; duplicate solves still award once.
        const results = await db.batch([attempt, db.prepare(`INSERT OR IGNORE INTO solved(user,challenge,points)
          SELECT ?,?,MAX(0,?-${deferredHintCostSQL}) WHERE ${unsolvedForTeamSQL} AND ${gate}`)
          .bind(u.id,c.id,c.points,u.id,c.id,u.id,c.id,...versions),
          // The final solver filled the last slot in the preceding statement.
          db.prepare(`INSERT OR IGNORE INTO earned_rewards(user,challenge,payload) SELECT user,challenge,${hintAdjustedRewardsSQL} FROM solved WHERE user=? AND challenge=? AND ${revisionGate}`).bind(...hintAdjustedRewardsBindings(c.rewards,u.id,c.id),u.id,c.id,...revisions)]);
        if (!(results[0].meta?.changes ?? results[0].changes)) return changed();
        const award = (await playerCompletions(db, u.id)).find(r => r.challenge === c.id);
        return json({
          correct: true,
          awardedPoints: (results[1].meta?.changes ?? results[1].changes) ? award.points : 0,
          ...(await gameState(u.id, admin, u.spawn.map)),
        });
      }
    }
    return json({ error: "Not found." }, 404);
  }
  return async (req) => {
    try {
      return await dispatch(req);
    } catch (e) {
      if (e instanceof SyntaxError)
        return json({ error: "Invalid JSON." }, 400);
      console.error("Game API request failed:", e.name);
      return json(
        { error: "The expedition is temporarily unavailable. Please retry." },
        503,
      );
    }
  };
}

export function createApi(options) {
  return async (req) => {
    // Presence POST/DELETE only update ephemeral positions. All other writes may
    // affect shared totals; invalidate before and after, even on partial failure.
    const url = new URL(req.url);
    const mutating = !['GET','HEAD'].includes(req.method) && url.pathname !== '/api/presence' && req.headers.get('origin') === url.origin;
    if (mutating) invalidateSharedCache(options.db);
    try {
      const current = await activeTheme(options.db, options.config, { readOnly: url.pathname === "/api/presence" });
      return await createRequestApi({
        ...options,
        config: {
          ...options.config,
          characters: current.theme.characters.filter(c => c.appearanceFor !== "entity"),
          audio: current.theme.audio,
        },
        theme: current.theme,
        themeRevision: current.revision,
      })(req);
    } catch (e) {
      console.error("Theme configuration unavailable:", e.name);
      return json(
        { error: "The game is temporarily unavailable. Please retry." },
        503,
      );
    } finally {
      if (mutating) invalidateSharedCache(options.db);
    }
  };
}
