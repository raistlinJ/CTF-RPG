CREATE TABLE IF NOT EXISTS private_messages (
  id TEXT PRIMARY KEY,
  sender_user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  recipient_user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_private_sender ON private_messages(sender_user,created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_private_recipient ON private_messages(recipient_user,created_at);
