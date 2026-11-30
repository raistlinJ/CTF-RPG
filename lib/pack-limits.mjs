// CTF-RPG — Copyright Jaime C Acosta 2026
export const CONTENT_PACK_LIMIT = 8 * 1024 * 1024;
export const THEME_PACK_LIMIT = 32 * 1024 * 1024;
export const MAX_THEME_MAPS = 60;
export const IMAGE_FILE_LIMIT = 4 * 1024 * 1024;
export const CHALLENGE_FILE_LIMIT = 4 * 1024 * 1024;
export const MIDI_FILE_LIMIT = 5 * 1024 * 1024;
export const THEME_UPLOAD_LIMIT = THEME_PACK_LIMIT + 1024 * 1024;
export const PACK_IMPORT_REQUEST_LIMIT = THEME_PACK_LIMIT + CONTENT_PACK_LIMIT + 1024 * 1024;
// A complete backup includes source/assets, the reusable seed, and active imports.
export const FULL_BACKUP_LIMIT = 96 * 1024 * 1024;
// Native backups include the built-in theme library as well as the active theme.
export const PUBLIC_BACKUP_ASSET_LIMIT = 32 * 1024 * 1024;
export const CTFD_SOURCE_ZIP_LIMIT = 512 * 1024 * 1024;
export const CTFD_UPLOAD_ZIP_LIMIT = 64 * 1024 * 1024;
export const CTFD_IMPORT_REQUEST_LIMIT = CTFD_UPLOAD_ZIP_LIMIT + 1024 * 1024;
export const CTFD_METADATA_LIMIT = 16 * 1024 * 1024;
