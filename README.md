# CTF-RPG

Copyright © 2026 Jaime C Acosta. A reusable classroom RPG with configurable themes, challenges, teams, and scoring.

A playable overhead winter RPG for students. Choose a superhero-inspired Web Ranger, Thunder Knight, or Shield Sentinel when creating an account. That selection is bound to the account unless the teacher assigns a different hero in YAML. Explore with arrow keys or WASD, and press Enter (or tap Search nearby) within two tiles of a treasure. Correct answers award points once; points and heroes persist in the server database. Mobile direction controls are included.

## Build a 3D adventure

[CTF-RPG Studio](studio/README.md) converts a game export into an editable 3D world. Run `docker compose -f compose.studio.yaml up --build` and open [Studio on localhost](http://127.0.0.1:4176). You can try the sample, generate scenery offline or connect an optional model endpoint. Import the enhanced ZIP into this version of CTF-RPG to enable the third-person view alongside classic 2D.

On a touchscreen, use the lower-left joystick to move in 3D. Push farther to speed up, reach the rim to run, and release to stop. Drag the world with a second finger to turn the camera while moving. Keyboard players can use WASD or the arrow keys and hold **Shift** to run.

In multiplayer 3D, click or tap another character or their floating username, type a private message, and press **Enter**. The **DM** tab in the bottom-left chat shows unread counts and a conversation picker. Use **T** to reply in the selected channel or the player icon to open the player card. After your first exchange you can keep chatting across rooms, subject to player visibility, messaging settings and mutes.

Only the participants can retrieve a private conversation through the game. The server stores messages in its database and displays the latest 50 per thread. Game exports and in-game backup files omit private messages. Restoring a game backup replaces the accounts and clears these threads.

## Run on your own server

Use the standalone Node/SQLite option described in [SELF_HOSTING.md](SELF_HOSTING.md). Copy `.env.sample` to the root `.env`, choose `ADMIN_USERNAME` and `ADMIN_PASSWORD`, then run `npm ci`, `npm run build:selfhost`, and `npm run start:selfhost`. Manage accounts, appearances, maps and MIDI audio through the admin UI. `content/game.yaml` is no longer used.

For Docker Compose, copy [.env.sample](.env.sample) to `.env` and edit its settings. The sample covers HTTP/HTTPS ports, the YAML config path, public origin and certificate hostname; administrator credentials belong in the selected YAML file. See [Docker setup](SELF_HOSTING.md#docker-compose).

## Run the Cloudflare preview locally

Requires Node 22.13+.

```sh
npm ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_long_matthew_murdock.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_white_maria_hill.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_melodic_stephen_strange.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0003_chief_xorn.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0004_high_sentinels.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0005_conscious_magneto.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0006_mixed_blue_blade.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0007_whole_white_tiger.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0008_broad_jazinda.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0009_concerned_reptil.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0010_equal_beyonder.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0011_overconfident_captain_britain.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0012_petite_mantis.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0013_lean_darkstar.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0014_abandoned_rhino.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0015_optimal_greymalkin.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0016_admin_user_actions.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0017_team_point_awards.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0018_challenge_cutscenes.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0019_inventory_locks.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0020_hint_reward_costs.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0021_entity_activations.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0022_smiling_strong_guy.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0023_light_lord_hawal.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0024_entity_dialogue_outputs.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0025_team_management.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0026_initial_character_choice.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0027_remove_api_tokens.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0028_personal_chat_mutes.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0029_chat_history.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0030_social_performance.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0031_notification_revisions.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0032_player_emotes.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0033_emoji_recipients.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0034_entity_emoji_discoveries.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0035_upfront_hint_points.sql
npm run dev
```

Apply each migration only once, in order, to a new local database. Existing preview databases need only the new migration. Open the URL printed by the development server. Production schema migrations are included in Sites publication. `npm run build` builds a Cloudflare Worker; the D1 binding is `DB`.

## Scoreboard, accounts, and backups

Students open **Scores** in a modal showing team totals, or visit `/scoreboard`. Admins can toggle user/team scores, manage users at `/admin/users`, and download a full recreation ZIP with accounts and progress. See [BACKUPS.md](BACKUPS.md) for features, export contents, and restore commands.

## Admin challenge editor

Open `/admin` to view the full town and interiors, select locations, and create or edit challenges. Configure self-hosted administrators with `role: admin` in your private game YAML. The hosted owner can use trusted Sites sign-in. Saved edits persist in the database and can be exported as YAML. See [ADMIN_GUIDE.md](ADMIN_GUIDE.md).

## Add or edit challenges

The starting set comes from `content/challenges.yaml`; after the first admin save, the database-backed set is authoritative. The YAML supports challenge text, points, accepted flags, case sensitivity, multiple hints with costs, and downloadable files. See [CHALLENGES.md](CHALLENGES.md) for a complete YAML example, field definitions, scoring, and compatibility with the original format. Flags and locked hint text stay on the server. For REST administration with account login and session cookies, see [REST_API.md](REST_API.md).

Restart your standalone Node server after YAML changes. For Sites, rebuild and republish. A hint purchase unlocks it for all current teammates. Point costs are deducted once from the team’s earned expedition points at purchase time.

Manage optional discovery/solve MP4 or WebM videos, colored keys, incantations, and hint prices in the challenge editor. Cutscenes play in a browser modal; players can press **Space** to skip and can replay unlocked scenes. **Inventory** sits beside **Search nearby**. Configure character dialogue in **Theme → Maps & transport → Non-Player Entities**, then connect solved challenges and spoken-to characters in **Challenges → Dependencies**. See [the admin guide](ADMIN_GUIDE.md#challenge-dependencies) for entity creation, deletion, and progression.

## Map coordinates and locations

See [MAP_GUIDE.md](MAP_GUIDE.md) for the expanded town, Santa's castle, all house doors, interior coordinates, furniture collision, and placing treasures indoors. Walk into a lit doorway to enter, and through the southern door to exit. The default town is 40 × 28 tiles. [Map sizes](MAP_GUIDE.md#map-size) go up to 160 × 112. X increases east and Y increases south. Challenge YAML's optional `map` defaults to `town`.

## Accounts and scope

Usernames are case-insensitive, 3–24 letters/digits/underscores/hyphens. Passwords have 8–128 characters and are stored as salted PBKDF2-SHA256 hashes (100,000 iterations). Random server sessions use HttpOnly, SameSite=Lax cookies with a seven-day expiry; HTTPS cookies are Secure. Hero selection and scoring are enforced on the server, and duplicate rewards are prevented with a database primary key. Writes check same-origin requests.

This version includes a teacher challenge editor; admins can reset passwords and delete selected users through **Users**. Self-service password recovery is not included. The standalone server includes basic login rate limiting; the hosted version has no application-level limiter. Add those before a large public classroom rollout. Current hosted publication is private to the site owner; sharing access must be configured before students can visit. Hero designs and game artwork are original pixel-style interpretations rather than copied game assets. Movement is client-side; this is a learning game, not a competitive anti-cheat system.

An optional browser WebMCP `read_expedition` tool exposes the same visible position and score when the browser supports it. It never exposes passwords or answers.

## Teams

Students create a team with a name and password, or join an existing team after signing in. Team passwords have 8–128 characters and are stored as salted hashes. Team names are unique ignoring case. Membership persists across logins; students cannot leave or switch teams. Challenge completion and earned points are shared by current teammates: the first solve awards points once, marks the challenge solved for everyone, and unlocks its prerequisites and rewards for the team. Repeated teammate solves add no points. Hints and their point/item costs are shared too; the same hint is charged once per team. Instructor grading also awards once per team; regrading the original award updates the shared score. Existing duplicate awards count the highest saved points once per team/challenge. Only admins may disband a team, which releases its members to choose again without changing individual scores.

Admins use **Manage** in the game header. **Teams → Team size** (`/admin/teams/configuration`) sets the team limit. **Players & messages** (`/admin/teams/players`) controls player visibility and team messaging; **Scoreboard** (`/admin/teams/scoreboard`) controls ranking access and defaults. **Teams → Manage teams** (`/admin/teams`) shows searchable team rows with names, status, members, scores and point gifts. Check individual rows or **Select all shown teams**, then use **Mute chat**, **Unmute chat**, **Disable**, **Enable**, or **Delete**. Selection remains available while filtering; **Clear selection** removes all selected teams. Click a team row to view its card and messages; **Gift points** and expandable gift history remain available on each row. Set the maximum team size from 1–100 (default 4). The creator and disabled members count toward capacity. Lowering the limit retains existing members but prevents joins to full teams. All management pages enforce admin authorization.

Team mute prevents all current and future members from sending team or instructor messages; they can still receive and read messages. Unmuting a team keeps any individual account mutes. Disable pauses student access and sign-in, prevents new joins, and hides the team from player lists and rankings without changing individual account flags, memberships or earned progress. **Enable** restores participation. Administrators retain access to management. **Delete** requires confirmation, disbands selected teams, removes team-owned chat and point gifts, and releases members to choose a team again. Accounts, individual points and challenge progress remain saved. A stale selected team rejects the entire bulk action; refresh before retrying. Full backups retain team mute/disable status and revisions.

**Social → Notifications** sends announcements and lists sent notifications across pages. Use **Delete** on an announcement or **Clear all notifications** to remove the loaded history across every audience and page, with confirmation. Delivery/read records are removed too; newer announcements remain, and chats are separate. **Social → Chats** (`/admin/social/chats`) shows team and instructor messages with sender and recipient details, text search, direction filters, and pagination. Administrators can permanently delete individual messages or confirm **Clear all chats** across every team and the instructor inbox, regardless of filters. Messages newer than the loaded history remain. In the game's Messages panel, **Clear my chats** asks for confirmation and hides past sent and received chats only for that user, including old message badges. Other participants and administrators retain their history; new messages still arrive. Full backups retain personal clear settings. Native SQLite creates the new settings table automatically; existing D1 installations need migration `0029_chat_history.sql`.

Use **Gift points** on a team to award 1–10,000 whole points with a required comment. Gifts count once toward the team total and remain separate from individual earned points. Members see **+N pts added** on the game screen; hover, focus, or tap to read the comment. Manage shows gift history. Full backups preserve gifts and comments. Disbanding a team removes its gifts; members retain individual progress.

Full backups include teams, team password hashes, memberships, and the saved size limit. Older backups without teams still restore successfully.

## Scaling and load testing

Player polling combines presence and notification summaries, pauses in hidden tabs, and backs off after failures. Shared aggregates have a bounded two-second cache; personal visibility and mute rules remain per request. Admin chat history uses cursor pagination and indexed ordering. Native sign-in limits allow a larger shared-network budget while retaining per-account throttling. See [SCALING.md](SCALING.md) for details, database migration, and a repeatable load test using an isolated server and disposable database.

## Theme and content packs

Administrators can use **Manage → Import & backup** (`/admin/data`) to export/import reusable themes separately from challenge content. Themes own map artwork/layout, entrances, characters/sprites, and MIDI; content owns challenge text/flags/points/hints/locations/downloads. Neither includes accounts or progress. Full backup still includes the complete system, including imported assets and the active theme. See [THEMES.md](THEMES.md) for formats, limits, authoring, and paired imports. Self-hosters must preserve `data/pack-assets` together with their SQLite database (the Docker data volume already covers it).

## Automatic and manual grading

Every challenge supports `grading: automatic` (the default) or `grading: manual`, selected with **Answer checking** in the challenge editor. Automatic challenges require accepted flags. Manual challenges accept a written response of up to 20,000 characters and do not require flags. Responses are private to the student and admins, can be updated until graded, and freeze new hint purchases once submitted.

Admins use `/admin/challenges/review` (**Challenges → Grade written answers**) to award a whole-number grade from 0 to the submission's saved maximum and provide feedback. Only point costs recorded under the previous scoring rules can reduce the grade award, with a minimum award of 0. Regrading updates the existing award and scoreboard. Response revisions prevent stale edits or grades from overwriting newer work. Full backups retain responses/grades/feedback; theme and content packs exclude them. Use new IDs for new tests; grading mode cannot be changed after responses or awards exist.

The built-in **Agentic Circuit** theme is available under **Theme → Theme library**. See [the course theme guide](themes/agentic-circuit/README.md) for activation, maps, and test preparation.

## Included theme packs

The repository includes both [North Pole](themes/north-pole/README.md) and [Agentic Circuit](themes/agentic-circuit/README.md), with ready-to-import ZIPs in [theme-packs](theme-packs/README.md). Rebuild both with `npm run themes:build`. Doom’s Winter Dominion adds a Doctor Doom × Christmas event world with 25 appearances, seventeen maps, and a separate 15-challenge practice adventure; see [the holiday theme guide](themes/doom-holiday/README.md).

## CTFd imports

CTFd imports convert standard prerequisites into working graph connections; the preview shows connections and any missing or skipped prerequisites. See [the CTFd import guide](ADMIN_GUIDE.md#importing-ctfd-exports).

## Challenge dependencies

Admins can connect challenge prerequisites under **Challenges → Dependencies** (`/admin/challenges/dependencies`). Players unlock a challenge after completing every prerequisite. Graph connections are retained in challenge YAML, content packs, and full backups. See [ADMIN_GUIDE.md](ADMIN_GUIDE.md#challenge-dependencies) for graph controls and progression rules.

## Inventory and locked routes

Challenges can award reusable colored keys and teach incantations. Players open **Inventory** from the link to the left of **Search nearby** below the map. Administrators configure key or phrase requirements on new transports and existing building doors under **Theme → Maps & transport → Transport**, and configure rewards under **New challenge / Edit challenge → Rewards → Inventory rewards**. Unlocks and inventory persist per player and are included in full backups. See [the admin guide](ADMIN_GUIDE.md#locked-doors-portals-and-inventory).
