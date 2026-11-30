// CTF-RPG — Copyright Jaime C Acosta 2026
export const CONTENT_PACK_LIMIT = 8 * 1024 * 1024;
export const THEME_PACK_LIMIT = 512 * 1024 * 1024;
export const MAX_THEME_MAPS = 100;
export const MAX_CHALLENGES = 500;
export const IMAGE_FILE_LIMIT = 8 * 1024 * 1024;
export const CHALLENGE_FILE_LIMIT = 4 * 1024 * 1024;
export const MIDI_FILE_LIMIT = 5 * 1024 * 1024;
// Allow one full batch of image or MIDI uploads plus multipart fields.
export const THEME_UPLOAD_LIMIT = Math.max(10 * IMAGE_FILE_LIMIT, 20 * MIDI_FILE_LIMIT) + 1024 * 1024;
export const MAP_UPLOAD_REQUEST_LIMIT = IMAGE_FILE_LIMIT + 1024 * 1024;
export const PACK_IMPORT_REQUEST_LIMIT = THEME_PACK_LIMIT + CONTENT_PACK_LIMIT + 1024 * 1024;
// Leave room for the expanded recreation kit, its base64 copy, site assets and saved content.
export const FULL_BACKUP_LIMIT = THEME_PACK_LIMIT + 128 * 1024 * 1024;
// Native backups include the built-in theme library as well as the active theme.
export const PUBLIC_BACKUP_ASSET_LIMIT = 32 * 1024 * 1024;
export const CTFD_SOURCE_ZIP_LIMIT = 512 * 1024 * 1024;
export const CTFD_UPLOAD_ZIP_LIMIT = 64 * 1024 * 1024;
export const CTFD_IMPORT_REQUEST_LIMIT = CTFD_UPLOAD_ZIP_LIMIT + 1024 * 1024;
export const CTFD_METADATA_LIMIT = 16 * 1024 * 1024;
