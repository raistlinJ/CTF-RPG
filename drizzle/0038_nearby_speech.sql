CREATE TABLE IF NOT EXISTS player_speech (
  user TEXT PRIMARY KEY REFERENCES player_presence(user) ON DELETE CASCADE,
  map TEXT NOT NULL,
  theme_revision INTEGER NOT NULL,
  text TEXT NOT NULL,
  audience TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
