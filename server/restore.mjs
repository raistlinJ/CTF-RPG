import { readFileSync, mkdirSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { stringify } from "yaml";
import { createHash } from "node:crypto";
import { backupAssetPaths, validateSnapshot } from "./backup.mjs";
import { assetKeyPattern } from "./packs.mjs";
import { restoreRecords } from "./restore-records.mjs";
import { createSQLiteAdapter, initializeSchema } from "./sqlite.mjs";
const args = process.argv.slice(2),
  file = args.find((a) => !a.startsWith("--"));
if (!file)
  throw Error(
    "Usage: npm run restore -- backup.json [--replace] [--admin USERNAME]",
  );
const snapshot = validateSnapshot(
    JSON.parse(readFileSync(resolve(file), "utf8")),
  ),
  root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const adminIndex = args.indexOf("--admin");
if (adminIndex >= 0) {
  const name = args[adminIndex + 1]?.toLowerCase(),
    a = snapshot.accounts.find((a) => a.username === name);
  if (!a) throw Error("The --admin username is not in this backup.");
  a.role = "admin";
  a.managed = 1;
  a.provisioned = 1;
  a.disabled = 0;
  snapshot.config.admin.protectedUsername = name;
  snapshot.config.accounts.users = [...snapshot.config.accounts.users.filter(u => u.username !== name), {username:name, role:'admin', hero:a.hero, spawn:a.spawn, passwordHash:a.hash, salt:a.salt}];
}
const path = resolve(
  process.env.DATABASE_PATH || resolve(root, "data/quest.sqlite"),
);
mkdirSync(dirname(path), { recursive: true });
const sqlite = new DatabaseSync(path);
initializeSchema(sqlite);
try {
  if (
    !args.includes("--replace") &&
    (sqlite.prepare("SELECT COUNT(*) AS n FROM students").get().n ||
      sqlite.prepare("SELECT COUNT(*) AS n FROM challenge_catalog").get().n ||
      sqlite.prepare("SELECT COUNT(*) AS n FROM teams").get().n ||
      sqlite.prepare("SELECT COUNT(*) AS n FROM deleted_accounts").get().n)
  )
    throw Error(
      "Restore requires an empty database. Use --replace only when you intend to replace its accounts and progress.",
    );
  // Verify uploads before touching accounts or catalogs. A separate ASSET_PATH
  // needs its own copy, even when the snapshot is restored from another folder.
  const source = resolve(dirname(resolve(file)), "data/pack-assets");
  const destination = resolve(process.env.ASSET_PATH || resolve(root, "data/pack-assets"));
  for (const url of backupAssetPaths(snapshot)) {
    if (!url.startsWith("/api/assets/")) continue;
    const key = url.slice("/api/assets/".length);
    if (!assetKeyPattern.test(key)) throw Error("Invalid backup file name.");
    const target = resolve(destination, key);
    const existing = existsSync(target);
    const input = existing ? target : resolve(source, key);
    if (!existsSync(input)) throw Error(`Missing ${key}. Extract the complete backup including data/pack-assets before restoring.`);
    const bytes = readFileSync(input);
    if (createHash("sha256").update(bytes).digest("hex") !== key.split(".")[0])
      throw Error(`File checksum mismatch for ${key}. Restore stopped before changing the database.`);
    if (!existing) {
      mkdirSync(destination, { recursive:true });
      writeFileSync(target, bytes, {flag:"wx"});
    }
  }
  await restoreRecords(createSQLiteAdapter(sqlite), snapshot);
  mkdirSync(resolve(root, "content"), { recursive: true });
  // Credentials remain in the restored database. Only the protected name belongs
  // in deployment configuration; never export an original .env or plaintext pass.
  const envPath = resolve(root, ".env");
  const sourceEnv = existsSync(envPath) ? readFileSync(envPath, "utf8")
    : existsSync(resolve(root, ".env.sample")) ? readFileSync(resolve(root, ".env.sample"), "utf8") : "ADMIN_USERNAME=\nADMIN_PASSWORD=\n";
  const name = snapshot.config.admin.protectedUsername || "";
  const restoredEnv = /^ADMIN_USERNAME=.*$/m.test(sourceEnv)
    ? sourceEnv.replace(/^ADMIN_USERNAME=.*$/m, `ADMIN_USERNAME=${name}`)
    : sourceEnv + `\nADMIN_USERNAME=${name}\n`;
  writeFileSync(envPath, restoredEnv, { mode: 0o600 });
  chmodSync(envPath, 0o600);
  writeFileSync(
    resolve(root, "content/challenges.yaml"),
    stringify({ challenges: snapshot.challenges }),
  );
  console.log(
    `Restored ${snapshot.accounts.length} accounts, ${snapshot.challenges.length} challenges, ${snapshot.solved.length} completions, and ${snapshot.purchasedHints.length} hint purchases. All users must sign in again.`,
  );
  if (!snapshot.config.admin.protectedUsername)
    console.log(
      "Set ADMIN_USERNAME in the root .env to an admin in this backup, or restore with --admin USERNAME. Existing passwords are restored from the database; ADMIN_PASSWORD is needed only to create a new administrator.",
    );
} finally {
  sqlite.close();
}
