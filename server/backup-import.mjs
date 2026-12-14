import { BACKUP_IMPORT_REQUEST_LIMIT } from "../lib/pack-limits.mjs";
import { defaultTheme, parseTheme } from "../lib/theme-schema.mjs";
import { validateSnapshot } from "./backup.mjs";
import {
  applyPack,
  openArchive,
  readImportForm,
  stage,
  stageStoredUpload,
  themeContentValid,
  withDefaultArtwork,
} from "./packs.mjs";
import { restoreRecords } from "./restore-records.mjs";
import { configuredCredentials } from "./passwords.mjs";

// Keep the destination administrator's credentials. Preserve the source
// account ID and history when the same administrator exists on both sides.
async function retainAdministrator({ db, config, administrator }, snapshot, theme) {
  const heroes = theme.characters.filter((c) => c.appearanceFor !== "entity");
  if (snapshot.accounts.some((a) => !heroes.some((c) => c.id === a.hero)))
    throw Error("The backup contains accounts without a playable appearance.");
  if (!administrator) return;
  const existing = snapshot.accounts.find((a) => a.username === administrator);
  if (
    (existing && (existing.disabled || existing.role !== "admin")) ||
    snapshot.deletedAccounts.some((a) => a.username === administrator)
  )
    throw Error(
      "The local administrator name conflicts with a disabled, deleted or student account in this backup. Restore on a separate server instead.",
    );
  const row = await db.prepare("SELECT * FROM students WHERE username=?").bind(administrator).first();
  const cfg = config.accounts.users.find((a) => a.username === administrator);
  if (!row && !cfg) throw Error("The local administrator account is missing.");
  const credentials =
    !row?.managed && cfg ? await configuredCredentials(cfg, row) : { hash: row.hash, salt: row.salt };
  if (existing) Object.assign(existing, credentials);
  else
    snapshot.accounts.push({
      ...credentials,
      username: administrator,
      id: crypto.randomUUID(),
      role: "admin",
      hero: heroes[0].id,
      heroSelected: 0,
      disabled: 0,
      muted: 0,
      revision: 1,
    });
}

export async function importBackup(req, context) {
  const { form, file, paired } = await readImportForm(req, context, BACKUP_IMPORT_REQUEST_LIMIT);
  const selection = form.get("selection");
  if (paired || !["theme", "content", "game", "full"].includes(selection))
    throw Error("Choose what to import from one backup ZIP.");
  if (selection === "full") {
    if (!context.canRestore)
      throw Error("Only the protected administrator can restore accounts and progress.");
    if (form.get("confirm") !== "RESTORE") throw Error("Type RESTORE to replace accounts and progress.");
  }
  const archive = await openArchive(file, "backup");
  const snapshot = validateSnapshot(JSON.parse(archive.source));
  const theme = withDefaultArtwork(snapshot.theme || defaultTheme(snapshot.config), (path) =>
    archive.names.has("public" + path),
  );
  // Never install application files, environment settings or arbitrary paths.
  const pack = {
    portable: true,
    value: { theme, challenges: snapshot.challenges },
    read(name) {
      const path = name.slice("assets".length);
      return archive.read(
        path.startsWith("/api/assets/") ? "data/pack-assets/" + path.slice(12) : "public" + path,
      );
    },
  };
  if (selection !== "full") return applyPack(context, form, pack, selection);

  themeContentValid(theme, snapshot.challenges);
  await retainAdministrator(context, snapshot, theme);
  const shared = new Map();
  const { db, store } = context;
  const mapped = await stage({ ...pack, value: theme }, "theme", store, shared);
  snapshot.theme = parseTheme(mapped, { allowLegacyAudio: true });
  snapshot.challenges = await stage({ ...pack, value: snapshot.challenges }, "content", store, shared);
  for (const key of new Set(snapshot.storedAssets)) {
    if (!shared.has("/api/assets/" + key))
      await stageStoredUpload(key, archive.read("data/pack-assets/" + key), store);
  }
  try {
    await restoreRecords(db, snapshot, context);
  } catch {
    throw Error(
      "The database could not apply the restore. Refresh and check the current game before trying again.",
    );
  }
  return { restored: true };
}
