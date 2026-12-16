// CTF-RPG — Copyright Jaime C Acosta 2026
export const CONTENT_PACK_LIMIT = 8 * 1024 * 1024;
export const THEME_PACK_LIMIT = 512 * 1024 * 1024;
export const MAX_THEME_MAPS = 200;
export const MAX_THEME_CHARACTERS = 60;
export const MAX_THEME_BOSSES = 60;
export const MAX_THEME_BUILDINGS = 58;
export const MAX_THEME_PORTAL_OVERRIDES = 2 * MAX_THEME_BUILDINGS;
export const MAX_THEME_TRANSPORTS = 400;
export const MAX_CHALLENGES = 1000;
export const GLB_FILE_LIMIT = 16 * 1024 * 1024;
export const IMAGE_FILE_LIMIT = 8 * 1024 * 1024;
export const CHALLENGE_FILE_LIMIT = 4 * 1024 * 1024;
export const MIDI_FILE_LIMIT = 5 * 1024 * 1024;
export const MAX_THEME_MEDIA = 120;
export const MAX_MIDI_TRACKS = 40;
export const MAX_LEGACY_MIDI_TRACKS = 200;
export const MAX_SOUND_CLIPS = 80;
// Allow one full batch of image or MIDI uploads plus multipart fields.
export const THEME_UPLOAD_LIMIT = Math.max(10 * IMAGE_FILE_LIMIT, 20 * MIDI_FILE_LIMIT) + 1024 * 1024;
export const MAP_UPLOAD_REQUEST_LIMIT = IMAGE_FILE_LIMIT + 1024 * 1024;
export const GAME_PACK_LIMIT = THEME_PACK_LIMIT + CONTENT_PACK_LIMIT;
export const PACK_IMPORT_REQUEST_LIMIT = GAME_PACK_LIMIT + 1024 * 1024;
// Leave room for the expanded recreation kit, its base64 copy, site assets and saved content.
export const FULL_BACKUP_LIMIT = THEME_PACK_LIMIT + 128 * 1024 * 1024;
export const BACKUP_IMPORT_REQUEST_LIMIT = FULL_BACKUP_LIMIT + 1024 * 1024;
// Native backups include the built-in theme library as well as the active theme.
export const PUBLIC_BACKUP_ASSET_LIMIT = 32 * 1024 * 1024;
export const CTFD_SOURCE_ZIP_LIMIT = 512 * 1024 * 1024;
export const CTFD_UPLOAD_ZIP_LIMIT = 64 * 1024 * 1024;
export const CTFD_IMPORT_REQUEST_LIMIT = CTFD_UPLOAD_ZIP_LIMIT + 1024 * 1024;
export const CTFD_METADATA_LIMIT = 16 * 1024 * 1024;

export const entryLimits = { theme: 1024, content: 250, game: 1274, backup: 25000 };
export function checkEntrySize(kind, name, size) {
  const limit = name === "game.json" ? CONTENT_PACK_LIMIT
    : kind !== "content" && /\.glb$/i.test(name) ? GLB_FILE_LIMIT
    : kind !== "content" && /\.(png|jpe?g|webp|gif)$/i.test(name) ? IMAGE_FILE_LIMIT
    : kind !== "content" && /\.midi?$/i.test(name) ? MIDI_FILE_LIMIT
    : CHALLENGE_FILE_LIMIT;
  if (size > limit)
    throw Error(`${name} exceeds the ${limit / 1048576} MB file limit for a ${kind} ZIP.`);
}
