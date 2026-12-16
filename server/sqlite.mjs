import {initializeChatSearch} from "./chat-search.mjs";
import {notificationRevisionSchema} from "./notification-revisions.mjs";
export function createSQLiteAdapter(sqlite, {statementLimit = 256} = {}) {
  const statements = new Map();
  return {
    capabilities: {notificationRevisions: !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name='social_revisions'").get(), chatSearch: !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name='team_messages_search'").get()},
    prepare(sql) {
      let statement = statements.get(sql);
      if (statement) statements.delete(sql);
      else statement = sqlite.prepare(sql);
      statements.set(sql, statement);
      if (statements.size > statementLimit) statements.delete(statements.keys().next().value);
      return {
        bind(...args) {
          return {
            async first() {
              return statement.get(...args) || null;
            },
            async all() {
              return { results: statement.all(...args) };
            },
            async run() {
              const r = statement.run(...args);
              return {
                meta: { changes: Number(r.changes) },
                changes: Number(r.changes),
              };
            },
            _execute() {
              if (statement.columns().length)
                return {
                  results: statement.all(...args),
                  meta: { changes: 0 },
                };
              const r = statement.run(...args);
              return {
                results: [],
                meta: { changes: Number(r.changes) },
                changes: Number(r.changes),
              };
            },
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((s) => s._execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
export function initializeSchema(sqlite) {
  sqlite.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS deleted_accounts(username TEXT PRIMARY KEY,deleted_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_user_action_guard(id TEXT PRIMARY KEY,valid INTEGER NOT NULL CHECK(valid=1));
CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,hash TEXT NOT NULL,salt TEXT NOT NULL,hero TEXT NOT NULL,spawn TEXT,role TEXT NOT NULL DEFAULT 'student',disabled INTEGER NOT NULL DEFAULT 0,managed INTEGER NOT NULL DEFAULT 0,provisioned INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,name TEXT NOT NULL,name_key TEXT NOT NULL UNIQUE,hash TEXT NOT NULL,salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS team_point_awards(id TEXT PRIMARY KEY,team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,points INTEGER NOT NULL CHECK(points BETWEEN 1 AND 10000),comment TEXT NOT NULL,awarded_by TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_team_point_awards_team_created ON team_point_awards(team,created_at);
CREATE TABLE IF NOT EXISTS team_members(user TEXT PRIMARY KEY REFERENCES students(id),team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members(team);
CREATE TABLE IF NOT EXISTS team_settings(id TEXT PRIMARY KEY,max_members INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS registration_settings(id TEXT PRIMARY KEY,allow_registration INTEGER NOT NULL CHECK(allow_registration IN (0,1)),revision INTEGER NOT NULL);
DROP TABLE IF EXISTS integration_tokens;
CREATE TABLE IF NOT EXISTS presence_settings(id TEXT PRIMARY KEY,visibility TEXT NOT NULL,revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS player_presence(user TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,map TEXT NOT NULL,x INTEGER NOT NULL,y INTEGER NOT NULL,theme_revision INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_player_presence_map_revision_updated ON player_presence(map,theme_revision,updated_at);
CREATE TABLE IF NOT EXISTS player_speech ( user TEXT PRIMARY KEY REFERENCES player_presence(user) ON DELETE CASCADE, map TEXT NOT NULL, theme_revision INTEGER NOT NULL, text TEXT NOT NULL, audience TEXT NOT NULL, created_at INTEGER NOT NULL );
CREATE TABLE IF NOT EXISTS player_emotes(user TEXT PRIMARY KEY REFERENCES player_presence(user) ON DELETE CASCADE,emoji TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS team_social_settings(id TEXT PRIMARY KEY,names INTEGER NOT NULL,scores INTEGER NOT NULL,messaging INTEGER NOT NULL,everyone_names INTEGER,everyone_scores INTEGER,everyone_messaging INTEGER,revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS private_messages (
  id TEXT PRIMARY KEY,
  sender_user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  recipient_user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_private_sender ON private_messages(sender_user,created_at);
CREATE INDEX IF NOT EXISTS idx_private_recipient ON private_messages(recipient_user,created_at);
CREATE TABLE IF NOT EXISTS team_messages(id TEXT PRIMARY KEY,sender_user TEXT REFERENCES students(id),sender_team TEXT REFERENCES teams(id) ON DELETE CASCADE,recipient_team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,sender TEXT NOT NULL,text TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_team_messages_recipient_created ON team_messages(recipient_team,created_at);
CREATE INDEX IF NOT EXISTS idx_team_messages_sender_team_created ON team_messages(sender_team,created_at);
CREATE INDEX IF NOT EXISTS idx_team_messages_sender_user_created ON team_messages(sender_user,created_at);
CREATE TABLE IF NOT EXISTS chat_history_settings(user TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,cleared_through INTEGER NOT NULL DEFAULT 0 CHECK(cleared_through>=0));
CREATE TABLE IF NOT EXISTS personal_chat_settings(user TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,mute_all INTEGER NOT NULL DEFAULT 0 CHECK(mute_all IN (0,1)),revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS personal_chat_mutes(user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,target TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,muted INTEGER NOT NULL CHECK(muted IN (0,1)),PRIMARY KEY(user,target),CHECK(user<>target));
CREATE TABLE IF NOT EXISTS challenge_settings(id TEXT PRIMARY KEY,visibility TEXT NOT NULL,revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scoreboard_settings(id TEXT PRIMARY KEY,visibility TEXT NOT NULL,mode TEXT NOT NULL,revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS instructor_messages(id TEXT PRIMARY KEY,sender_user TEXT NOT NULL REFERENCES students(id),team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,sender TEXT NOT NULL,text TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_instructor_messages_team_created ON instructor_messages(team,created_at);
CREATE INDEX IF NOT EXISTS idx_instructor_messages_sender_created ON instructor_messages(sender_user,created_at);
CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,author TEXT NOT NULL,scope TEXT NOT NULL,targets TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notification_recipients(notification TEXT NOT NULL REFERENCES notifications(id),username TEXT NOT NULL,PRIMARY KEY(notification,username));
CREATE INDEX IF NOT EXISTS idx_notification_recipient_username ON notification_recipients(username);
CREATE TABLE IF NOT EXISTS notification_reads(notification TEXT NOT NULL REFERENCES notifications(id),user TEXT NOT NULL REFERENCES students(id),read_at INTEGER NOT NULL,PRIMARY KEY(notification,user));
CREATE TABLE IF NOT EXISTS ctfd_imports(id TEXT PRIMARY KEY,digest TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL,report TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES students(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS entity_activations(user TEXT NOT NULL REFERENCES students(id),entity TEXT NOT NULL,PRIMARY KEY(user,entity));
CREATE TABLE IF NOT EXISTS entity_emoji_discoveries(user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,entity TEXT NOT NULL,emoji TEXT NOT NULL,discovered_at INTEGER NOT NULL,PRIMARY KEY(user,entity,emoji));
CREATE TABLE IF NOT EXISTS entity_dialogue_progress(user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,entity TEXT NOT NULL,session TEXT NOT NULL,node TEXT NOT NULL,text TEXT NOT NULL,path TEXT NOT NULL,completed INTEGER NOT NULL CHECK(completed IN (0,1)),PRIMARY KEY(user,entity));
CREATE TABLE IF NOT EXISTS entity_dialogue_outputs(user TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,entity TEXT NOT NULL,node TEXT NOT NULL,PRIMARY KEY(user,entity,node));
CREATE TABLE IF NOT EXISTS discovered_challenges(user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,PRIMARY KEY(user,challenge));
CREATE TABLE IF NOT EXISTS challenge_cutscenes(user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,phase TEXT NOT NULL CHECK(phase IN ('discovery','solve')),PRIMARY KEY(user,challenge,phase));
CREATE TABLE IF NOT EXISTS earned_rewards(user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(user,challenge));
CREATE TABLE IF NOT EXISTS unlocked_transports(user TEXT NOT NULL REFERENCES students(id),transport TEXT NOT NULL,signature TEXT NOT NULL,PRIMARY KEY(user,transport));
CREATE TABLE IF NOT EXISTS solved(user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,points INTEGER NOT NULL,PRIMARY KEY(user,challenge));
CREATE TABLE IF NOT EXISTS purchased_hints(user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,hint TEXT NOT NULL,cost INTEGER NOT NULL,PRIMARY KEY(user,challenge,hint));
CREATE TABLE IF NOT EXISTS answer_attempts(id TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,answer TEXT NOT NULL,question TEXT NOT NULL,object TEXT NOT NULL,correct INTEGER NOT NULL,submitted_team TEXT NOT NULL,submitted_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_answer_attempts_submitted ON answer_attempts(submitted_at);
CREATE INDEX IF NOT EXISTS idx_answer_attempts_correct_submitted ON answer_attempts(correct,submitted_at);
CREATE TABLE IF NOT EXISTS written_responses(user TEXT NOT NULL REFERENCES students(id),challenge TEXT NOT NULL,answer TEXT NOT NULL,question TEXT NOT NULL,object TEXT NOT NULL,max_points INTEGER NOT NULL,hint_cost INTEGER NOT NULL,submitted_at INTEGER NOT NULL,submitted_team TEXT,revision INTEGER NOT NULL DEFAULT 1,grade INTEGER,feedback TEXT NOT NULL DEFAULT '',reviewer TEXT,graded_at INTEGER,PRIMARY KEY(user,challenge));
CREATE TABLE IF NOT EXISTS theme_catalog(id TEXT PRIMARY KEY,payload TEXT NOT NULL,revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS challenge_catalog(id TEXT PRIMARY KEY,payload TEXT NOT NULL,revision INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_team_messages_created_id ON team_messages(created_at,id);
CREATE INDEX IF NOT EXISTS idx_instructor_messages_created_id ON instructor_messages(created_at,id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions(user,expires);
CREATE INDEX IF NOT EXISTS idx_solved_challenge ON solved(challenge);
CREATE INDEX IF NOT EXISTS idx_notifications_created_id ON notifications(created_at,id);`);
  if (!sqlite.prepare("PRAGMA table_info(team_messages)").all().some(c => c.name === "recipient_user"))
    sqlite.exec("ALTER TABLE team_messages ADD COLUMN recipient_user TEXT REFERENCES students(id) ON DELETE CASCADE");
  sqlite.exec("CREATE INDEX IF NOT EXISTS idx_team_messages_recipient_user_created ON team_messages(recipient_user,created_at)");
  if (!sqlite.prepare("PRAGMA table_info(written_responses)").all().some(c=>c.name==="submitted_team")) sqlite.exec("ALTER TABLE written_responses ADD COLUMN submitted_team TEXT");
  if (!sqlite.prepare("PRAGMA table_info(written_responses)").all().some(c=>c.name==="rewards_payload")) sqlite.exec(`ALTER TABLE written_responses ADD COLUMN rewards_payload TEXT NOT NULL DEFAULT '{"keys":[],"incantations":[]}'`);
  if (!sqlite.prepare("PRAGMA table_info(purchased_hints)").all().some(c=>c.name==="reward_cost")) sqlite.exec(`ALTER TABLE purchased_hints ADD COLUMN reward_cost TEXT NOT NULL DEFAULT '{"keys":[],"incantations":[]}'`);
  if (!sqlite.prepare("PRAGMA table_info(purchased_hints)").all().some(c=>c.name==="paid_upfront")) sqlite.exec("ALTER TABLE purchased_hints ADD COLUMN paid_upfront INTEGER NOT NULL DEFAULT 0");
  if (!sqlite.prepare("PRAGMA table_info(purchased_hints)").all().some(c=>c.name==="purchased_at")) sqlite.exec("ALTER TABLE purchased_hints ADD COLUMN purchased_at INTEGER");
  sqlite.exec(`INSERT OR IGNORE INTO earned_rewards(user,challenge,payload) SELECT user,challenge,'{"keys":[],"incantations":[]}' FROM solved`);
  const presenceColumns = sqlite.prepare("PRAGMA table_info(player_presence)").all();
  for (const name of ["offset_x", "offset_y", "typing_at"]) {
    if (!presenceColumns.some(c => c.name === name))
      sqlite.exec(`ALTER TABLE player_presence ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
  }
  const socialColumns = sqlite
    .prepare("PRAGMA table_info(team_social_settings)")
    .all()
    .map((c) => c.name);
  for (const name of [
    "everyone_names",
    "everyone_scores",
    "everyone_messaging",
  ])
    if (!socialColumns.includes(name))
      sqlite.exec(
        `ALTER TABLE team_social_settings ADD COLUMN ${name} INTEGER`,
      );
  const columns = sqlite
    .prepare("PRAGMA table_info(students)")
    .all()
    .map((c) => c.name);
  const teamColumns = sqlite.prepare("PRAGMA table_info(teams)").all().map(c => c.name);
  for (const name of ["muted", "disabled", "revision"])
    if (!teamColumns.includes(name)) sqlite.exec(`ALTER TABLE teams ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
  if (!columns.includes("spawn"))
    sqlite.exec("ALTER TABLE students ADD COLUMN spawn TEXT");
  for (const [name, type, defaultValue] of [
    ["role", "TEXT", "'student'"],
    ["disabled", "INTEGER", "0"],
    ["muted", "INTEGER", "0"],
    ["managed", "INTEGER", "0"],
    ["provisioned", "INTEGER", "0"],
    ["revision", "INTEGER", "0"],
    ["hero_selected", "INTEGER", "1"],
  ])
    if (!columns.includes(name))
      sqlite.exec(
        `ALTER TABLE students ADD COLUMN ${name} ${type} NOT NULL DEFAULT ${defaultValue}`,
      );
  sqlite.exec(notificationRevisionSchema);
  initializeChatSearch(sqlite);
}
