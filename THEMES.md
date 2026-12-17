# Reusable themes and challenge content

Open **Manage → Import & backup** (`/admin/data`) as an administrator. All imports and exports require administrator authorization on the server. Student access to the game does not grant pack-management access.

## What each pack contains

| Pack | Includes | Excludes |
| --- | --- | --- |
| Game ZIP | Active theme and challenges, library uploads, administrator and boss artwork, local media, attachments and file checksums | Accounts, teams, server settings, progress and retired files |
| Theme ZIP | Title/description, map images and names, spawn points, walkable bounds, blocked tiles, building entrances and exits, character IDs/names/sprites, media library and boss images, MIDI music and sound effects with their assignments | Challenge flags/text/hints, accounts, passwords, teams, scores |
| Content ZIP | Challenge text, points, flags and case sensitivity, hints and costs, map IDs/locations, local downloadable files and MP4/WebM cutscenes, external HTTPS links | Theme maps/art/music, accounts, passwords, teams, scores |
| Full backup ZIP | Runnable application/source, both active packs and assets, configuration, accounts/password hashes, teams/membership/size limit, scores/hint purchases | Active login sessions and environment secrets |

Content ZIPs contain accepted answers and locked hints: keep them private. Theme exports contain no account or challenge data. The public game can read active theme metadata and images so students can explore; administrative import/export routes remain protected.

## Copy a game in one ZIP

1. Save edits and open **Manage → Import & backup → Export**. Keep **World & media** and **Challenges & files** selected and choose **Download game ZIP**. Keep the file private because it contains answers and hints.
2. On the destination, open the same page and choose the ZIP under **Import**. Review the replacement and apply it. Back up the destination first if you need to undo the change.
3. The server checks both catalogs, file checksums, and challenge placements before activating the copy. Missing files, invalid placements, or incompatible existing player appearances stop the import. Both catalogs change together. Uploaded images and sounds retain their Media Library ownership.

The game ZIP contains `game.json` and an `assets/` directory. The manifest records each file’s SHA-256 checksum. The archive allows 520 MB compressed and expanded, 1,274 entries, 8 MB per image or manifest, 5 MB per MIDI track, and 4 MB per other file. Files linked in question and hint Markdown with paths such as `/downloads/worksheet.pdf` move into the destination’s local storage. External HTTPS URLs remain links. Files on separate student machines stay on those machines.

Use a [full backup](BACKUPS.md#full-export) for an entire server, including accounts, settings, and progress.

## Export and reuse

1. Export the theme and/or content ZIP from the admin page.
2. Import the theme on another installation of this application. If its map IDs or geometry differ from the currently loaded challenges, select both ZIPs together in **Import**.
3. Confirm the replacement. Paired files are validated together and committed together. Invalid packs leave the current theme and challenges active.
4. Reload the game and challenge editor. Existing students retain their accounts, teams, and earned points.

Content can also be imported independently when its map locations work with the current theme. A theme can be imported independently when current challenge locations still work with its maps. Existing character IDs used by accounts must remain in the imported theme; use account management to reassign characters before removing their IDs.

The theme page previews the current title, map/character counts, and challenge count. Changing a pack replaces its active collection; it does not append to it. Old progress is preserved. Use new challenge IDs and hint IDs for a distinct activity so previous completions and purchases do not apply to new questions. Exports are portable ZIPs, rather than links to the originating server.

Use **Theme → Media Library → Images** (`/admin/theme/media`) to upload and browse PNG, JPEG, WebP, or GIF images. **Theme → Appearances** (`/admin/theme/appearances`) assigns images to player and non-player appearances and boss styles; map backgrounds are assigned there under Map artwork. **Media Library** has Music and Sound effects tabs for the theme and uploaded files. **Theme → Sounds** assigns music and effects to maps and events. The administrator has its own image picker on Appearances. Set `adminSprite` in theme YAML to an image path, or `null` for the default Overseer. This image is reserved for admin avatars and included in theme packs and backups. Existing appearances can use any image in the theme; new appearances can be offered to players, non-player entities, or both. An unused upload can be deleted from the library and future exports. Imported theme artwork is read only. Uploaded images remain in the media library even while unassigned, so theme exports and backups retain them. A theme import treats its included images as theme artwork; a full backup restore retains which images were local uploads. Each image file can be at most 8 MB, and all theme assets together must fit within 512 MB, including audio, retained original artwork, and unused uploads.

## Edit a theme ZIP

Extract an exported pack. Its structure is:

```text
 theme.yaml
 assets/
   maps/town.png
   sprites/web.png
   audio/north-pole.mid
```

Only referenced local assets are required. The exact paths may differ: assets exported after an import commonly appear under `assets/api/assets/` with names derived from their contents. Keep the manifest paths and corresponding `assets` paths together. You can rename them together to friendly paths before importing.

Example `theme.yaml` for a single-map world:

```yaml
format: quest-theme
version: 1
title: Island Quest
description: Explore together
world:
  startMap: island
  renderer: tiles
  buildings: []
  trees: []
  maps:
    - id: island
      name: The Island
      bounds: {left: 1, right: 38, top: 1, bottom: 26}
      spawn: {x: 18, y: 20}
      exit: null
      background: /maps/island.png
      floor: '#dfedef'
      wall: '#1b2e39'
      obstacles:
        - {x: 25, y: 12, w: 3, h: 4}
characters:
  - id: web
    name: Island Explorer
    subtitle: Ready to explore.
    sprite: /sprites/explorer.png
    fallback: web
    appearanceFor: both # player, entity, or both; omitted means both
adminSprite: null # Default Overseer; or a local PNG/JPEG/WebP/GIF path
audio:
  midi: /audio/island.mid
  loop: true
  volume: 0.15
```

Place the image at `assets/maps/island.png`, sprite at `assets/sprites/explorer.png`, and MIDI at `assets/audio/island.mid`. Set `audio.midi` or an image path to `null` to omit it. Preserve other character IDs if destination accounts already use them. Import matching content referring to `island` rather than `town`.

Each map supports an optional `gridScale` of 1, 2 or 4. Omitted values use 1. The [map size table](MAP_GUIDE.md#map-size) lists tile dimensions and suggested image sizes. Coordinates are zero-based integers with inclusive bounds. Backgrounds scale to fill the grid. The image supplies the visual world, while `bounds` and `obstacles` determine movement. A background-less map uses floor/wall colors and visible obstacle/entrance tiles. PNG, JPEG, WebP, and GIF are supported for map images and sprites. Transparent single-frame PNG sprites work best; sprites are centered on the player's tile and drawn about 42 pixels tall. MIDI files provide muteable background music.

Each map can optionally set `music` to the MIDI path of a track in `audio.playlist` (or `audio.midi` for a single-file theme). Omit it or set `music: null` to keep whatever is already playing when the player enters that map. Moving between maps assigned the same track does not restart it.

Themes can also include short WAV, MP3, or OGG sound effects under `sounds`. Each clip must appear in `sounds.clips`; `sounds.maps` maps a map ID to a clip path, while `sounds.events` maps event IDs to clip paths. Supported events are `spawn`, `transport`, `discovery`, `correct` (regular challenge), `bossSolved`, `keyObtained`, `incantationObtained`, `expeditionComplete`, `submitted`, `incorrect`, `interaction` (non-player entity), `hintUnlocked`, `lockedRoute`, `routeUnlocked`, and `searchEmpty`. Omitted or `null` assignments play no effect. Optional `sounds.volumes` holds `music`, `maps`, and `events` objects mapping map/event IDs to volume numbers from 0 to 1. A value of 0 is silent. Missing music volumes fall back to `audio.volume`; missing effect volumes use 0.25. Each assignment has its own volume even when clips are shared. Map music volume applies on every map, including maps set to None that retain the current track. Include each clip in the theme ZIP's `assets/` directory. The bundled North Pole and Agentic Circuit themes supply default effects for every map and event; administrators can change any assignment to **None**.

For each interior map, add exactly one `world.buildings` entry whose `id` matches that map. Its x/y/w/h locate the building on the starting world map. Its door must lie on the building's bottom edge. The tile immediately below the door must be reachable. Walking onto the door takes the player to that interior's `spawn`. Walking onto the interior's `exit` returns the player to the tile below the world-map door. Spawns and exits must be reachable and cannot be blocked. Buildings cannot overlap.

Example entrance (the referenced interior must also appear in `maps`):

```yaml
buildings:
  - id: lodge
    name: Island Lodge
    x: 20
    y: 9
    w: 3
    h: 4
    door: {x: 21, y: 12}
    color: '#654321'
```

The existing North Pole is now defined in `lib/default-world.json`, with map PNGs in `public/maps` and hero PNGs in `public/sprites`. These are baseline theme assets. The built-in North Pole theme supplies default characters and music. Admin imports persist the active theme in the database and override those baselines without rebuilding. Shared interface controls and the fallback character renderer remain application code, while the theme owns world artwork, layout, and characters.

## Edit a content ZIP

A content pack contains `content.yaml` and `assets/` files for local downloads:

```yaml
format: quest-content
version: 1
challenges:
  - id: island-clue-1
    map: island
    object: Buried clue
    location: {x: 19, y: 20}
    region: East beach
    text: Read the attached file. What is the answer?
    points: 100
    flags: ['YOUR-ANSWER']
    caseSensitive: false
    hints:
      - id: clue
        label: A small clue
        text: Look at the first line.
        cost: 10
    downloads:
      - name: Puzzle file
        url: /downloads/puzzle.txt
        filename: puzzle.txt
```

Place the file at `assets/downloads/puzzle.txt`. PDF, UTF-8 TXT/CSV, ZIP, images, and MIDI retain their types. Other downloadable file types (for example PCAP, documents, or binary puzzles) are stored as opaque attachments; their original download filename is preserved. External HTTPS URLs remain links; their external bytes are not downloaded or bundled. See `CHALLENGES.md` for challenge behavior. Use the normal challenge editor for daily authoring, then export the collection as a content pack.

Rezip **the manifest and assets directory at the ZIP root**, not an enclosing folder. The importer rejects unknown manifest versions, duplicate IDs, blocked/unreachable challenge locations, unsupported or disguised theme/media file types, missing files, and unsafe archive paths. Theme ZIPs allow **512 MB compressed and expanded**, **8 MB per image**, **5 MB per MIDI file**, **4 MB per other file**, and **1,024 entries**. Content ZIPs allow **8 MB compressed and expanded**, **4 MB per file**, and **250 entries**. Paired uploads have a **521 MB** request limit. Your hosting provider or proxy may enforce a smaller upload limit. Theme images cannot be SVG/HTML, and theme music must be MIDI. Other challenge attachments are served as opaque downloads rather than executable website assets.

## Storage and self-hosting

Hosted assets live in the `QUEST_FILES` object-storage binding; active theme metadata and challenge collections live in the database. Self-hosted assets live in `data/pack-assets` (override with `ASSET_PATH`), alongside the persistent SQLite database. Keep this directory with the database when moving a server. Docker's existing `quest-data` volume persists both.

Full backups include imported asset bytes under `data/pack-assets` and the active theme in `backup.json`. Follow `BACKUPS.md` to recreate the application, restore accounts, and preserve both active packs. Older backups without a theme continue to use the bundled default theme.

Theme manifests may set `badge: cpu`, `badge: snowflake`, or `badge: compass` for the game/scoreboard icon. Omitted badges use the compass. The built-in Agentic Circuit course theme is selectable from the admin page; see `themes/agentic-circuit/README.md`. Challenge grading modes remain independent of every theme.

### Automatic placement repair

Importing a theme or content pack preserves valid, unique challenge positions first. Questions on blocked, unreachable, entrance/exit, duplicate, out-of-grid, or missing-map positions move to the nearest free reachable tile in their map (Manhattan distance; ties by row, then column). If that map is full or missing, the start map and remaining maps are used. Each tile holds one challenge; there is no fixed number of predefined placement slots.

If every map is full, the import pauses before changing data or storing assets. The admin sees the excluded question names and IDs and can cancel to choose a larger theme/reduce the content, or explicitly import only what fits. Keep the source ZIP or export current content before excluding questions. Import reports show relocated coordinates and excluded IDs. Challenge `dependsOn` connections are preserved. If a prerequisite cannot be placed, its dependent chain is also excluded and included in the preview; approving a partial import skips the entire affected chain. Accounts, teams, historical points, and written responses remain saved. Theme-only relocation updates the challenge catalog atomically with the theme; stale approvals are rejected.

### Edit map artwork and ground

Open **Theme → Media Library → Images** (`/admin/theme/media`), choose a PNG, JPEG, WebP, or GIF up to 8 MB, and click **Upload images**. The image library holds up to 120 entries. Under **Theme → Appearances → Map artwork**, choose it for a map and click **Save appearances**. This image-only update preserves challenge positions, ground, obstacles, boundaries, spawns, doors, portals, and locks.

**Clear selection** in the Media Library clears selected files before upload. **Reset original artwork** under Appearances restores the artwork from before the first replacement when you save appearances. Reset remains available after reloads and repeated replacements. The original artwork is retained with `originalBackground` in theme packs and full backups and counts toward the 512 MB theme asset limit. Image changes do not change the challenge catalog or relocate questions.

Artwork fills the selected tile grid. Ground is edited separately: select **Paint walkable**, **Paint blocked**, or **Set spawn**, then click or drag. Use arrow keys to select a tile and Enter or Space to apply the current tool. Fill/block controls are local edits until **Save map**. **Advanced** contains the map name, boundaries, and fill/block controls. Use **Place challenges on this map** to return to challenge placement. Switching maps or leaving with unsaved map edits asks before discarding changes.

Green tiles are reachable from the yellow spawn. In the painter, amber tiles are painted walkable but disconnected (portal tiles also have a cyan outline); gray tiles are blocked. The placement preview grays out all locations that cannot hold challenges. Cyan outlines mark portals. Artwork and portals stay in place; saves reject blocked spawns or unreachable door/exit approaches. Map saves are blocked when any saved challenge is on unusable ground or shares a tile. Select **Move challenge**, choose a challenge by its star or dropdown, then click a free reachable destination. Terrain and explicit challenge moves are saved atomically. Theme/content pack imports still use automatic placement repair. Map artwork and painted ground belong to the theme and travel with theme export/import and full backups. Keep the total theme assets within the 512 MB pack limit.

The YAML/JSON map field `ground` is an optional list of `[x, y]` walkable tiles (maximum 1,120). Omitted or `null` uses the existing bounds/obstacle rules. A list defines walking directly within the map bounds, overriding legacy obstacle and building collision tiles. Portals retain their destinations, and challenge placement still excludes portal tiles. The painter replaces the selected map's obstacle rectangles with this tile list. Other maps keep their existing layout.

**Location label** describes a challenge to students; changing it does not move the challenge. The selected map and X/Y coordinates set its actual position.

**Reset** discards unsaved artwork, ground, boundary, name, and spawn edits, returning to the last saved map. **Undo last save** restores the map from before the latest successful save made on the current page, including its prior artwork and collision settings. Undo is available until the page is reloaded or a different map is selected; exports/full backups preserve longer-term copies. Restoring a map rechecks challenge placement and keeps historical points and responses.

Painting fills skipped pointer positions with a continuous, connected stroke. Walkable floor needs a path to spawn to be reachable; paint that connection when an isolated tile turns amber. Tiles outside the boundary cannot be painted until the boundary is expanded.

The map editor marks challenge positions with gold stars (red when invalid). **Reset** also discards pending challenge moves. Invalid map saves are rejected before storing uploaded artwork, including requests attempting to bypass the disabled Save button.

### Non-player entities

Save character placement under **Theme → Maps, entities & transport → Non-player entities**, then open **Edit dialogue graph** for that character at `/admin/theme/entities/dialogue` to connect player choices to response screens.

**Theme → Maps, entities & transport → Non-player entities** (`/admin/theme/entities`) configures placed characters and branching conversations. Theme YAML stores them in optional `world.entities` (default `[]`). Each entity has `id`, `name`, `characterId` (a theme character’s ID), `map`, `location`, `startNode`, `nodes`, optional `restartable` (default true), and optional `dependsOn` (default `[]`). Nodes have an `id`, `text`, and `choices`; each choice has `id`, `label`, and `to` (the response node ID). IDs and locations must be unique, and response/appearance references must exist. A node without choices is an ending; loops are supported. Theme packs and full backups retain all dialogue definitions and the appearance assets already included for theme characters. Challenge IDs in `dependsOn` require solving those challenges; `npe:<entity-id>` references require speaking to those entities; `npe:<entity-id>:<final-node-id>` references require reaching that ending. Set connections under **Challenges → Dependencies**; combined imports validate references and reject mixed dependency loops. Players receive only currently unlocked entity locations, and dialogue becomes available when speaking nearby. See [the map guide](MAP_GUIDE.md#non-player-entities-and-dialogue) for authoring and player interaction.


Non-player entities support a **Tile allocation** of **1 × 1**, **2 × 2**, or **3 × 3** under **Theme → Maps & transport → Non-player entities**. The selected entity has an outline showing its full allocation. Coordinates specify its top-left tile; dragging any allocated tile keeps that grab position. The whole allocation must fit inside the grid and remain clear of challenges, spawns, doors, transports and other entities before saving. Non-walkable ground is allowed. Players can talk from any tile beside an edge; diagonal corners are out of range. Theme YAML uses `size: 1`, `size: 2`, or `size: 3` on each `world.entities` entry; omitted sizes default to 1. Theme packs and full backups retain the allocation. Artwork fits inside the allocated tiles. The entire allocation blocks movement, even when ground beneath it is painted walkable. Moving or removing an entity restores the underlying terrain. In-game names appear only when the player is one tile beside an edge, within interaction range, and hide again when they walk away; the admin placement editor always shows names.

For example, add this entry under `world.entities` in an existing theme. The `intro-quest` challenge must exist in the matching content catalog:

```yaml
entities:
  - id: trail-guide
    name: Trail guide
    characterId: web
    map: town
    location: {x: 16, y: 20}
    size: 2 # square tile allocation: 1, 2, or 3
    dependsOn: [intro-quest]
    startNode: greeting
    nodes:
      - id: greeting
        text: "The path ahead is open. Search for the next discovery."
        choices: []
```

To unlock a later challenge when the player speaks to this guide, add `dependsOn: ["npe:trail-guide"]` to that challenge's definition. Preserve entity IDs to retain activation history. When moving the activity between installations, import the matching theme and content together; theme/content packs carry definitions, while full backups also carry player activations.

### Transport tiles

Open **Theme → Maps & transport → Transport**, choose a different destination map, and click a free reachable tile. **Save map** activates the link; **Remove** deletes it, while **Reset** discards pending edits. Transport tiles appear purple with a double arrow in the editor and game. Select a transport and enter a **Marker label** of up to three characters to display a label in place of the arrow.

Touching a transport takes the player to the destination map's current spawn. That spawn becomes the return tile: step off it and back onto it to return to the exact source stairway used to arrive. Arrival itself never triggers another transport, so there is no immediate bounce; step away from a stair and back onto it to travel again. Several transports can share a destination, including multiple links from the same map, and the player returns to the specific stair they used. Nested trips remember up to 30 recent transport journeys during the current expedition. Travel history clears on login/reload or a normal building doorway transition. If the source stair is removed during a trip, the source map's spawn provides a fallback.

Source tiles must be reachable and cannot replace spawns, entrances, exits, challenges, or other transports. Destination spawns need a free reachable neighboring tile so the player can step off before returning. Transport source tiles and destination spawns cannot hold challenges. The editor and server reject invalid placements; move affected challenges before saving. A return tile without an active incoming journey does not teleport the player.

Links belong to the theme and are included in theme ZIPs and full backups, with backward-compatible empty defaults for older themes:

```yaml
world:
  transports:
    - id: campus-to-core
      map: town
      location: {x: 19, y: 20}
      to: castle
      label: RC
```

Upward arrivals follow the destination map's spawn setting; return arrivals follow the source stair's location. **Undo last save** restores the map and the transport links edited in that save.

### Admin-assigned starting positions

In **Manage → Users**, select an account, choose its starting map, then click a reachable tile to set its spawn position. Use **Theme default** to clear the assignment. These positions apply on sign-in and reload; students do not choose them. Assignments are included in full account backups. If a new theme removes a map or blocks an assigned tile, the explorer starts at the new theme’s default spawn until an admin updates the assignment.

Map IDs match the active theme; tile coordinates are zero-based within the selected grid. Starting positions are managed in the UI and saved in the database.

## Included demo adventures

**Environment Development: Launch Protocol** is an assignment theme set on one orbital systems deck. **Load assignment** imports the ten original Environment Development challenges in a strict prerequisite chain, together with the exercise PDF. It progresses from VM addressing through SQL diagnostics, nginx hosting, Webmin research and analysis, and the individual debrief. See the [assignment guide](themes/environment-development/README.md) for source preservation, accepted-answer compatibility, and portable packs. The reusable theme ZIP excludes challenge answers.

**North Pole**, **Agentic Circuit**, **Halloween Hollow**, and **Solstice Vanguard** are available in the admin Theme library. Each has **Use this theme** for artwork and world only, plus **Load demo adventure** for a confirmed paired import of world and ten practice challenges. Halloween Hollow adds original Halloween maps, characters, boss art, music, effects, puzzles, and progression. Solstice Vanguard adds an original holiday superhero city, team, boss, music, effects, and practice mission. Companion demo content is exported separately and never included in a reusable theme ZIP. See [North Pole](themes/north-pole/README.md), [Agentic Circuit](themes/agentic-circuit/README.md), [Halloween Hollow](themes/halloween/README.md), and [Solstice Vanguard](themes/solstice-vanguard/README.md). **Doom’s Winter Dominion** adds a Doctor Doom holiday world with 25 appearances, seventeen unique maps, original music, and a paired 15-challenge CTF. Its cast combines Doom, Thor, Doctor Strange, Squirrel Girl, Santa, a Doombot, and original Latverian holiday characters. Its expansion adds five Marvel heroes and five villains, plus office, orbital, and castle corridor maps. See [its guide](themes/doom-holiday/README.md). `npm run themes:build` validates and rebuilds the built-in theme/content packs and generated runtime content JSON; app builds run it automatically.

## Appearance catalogs and new locations

**Theme → Appearances** separates character appearances into **Players**, **Non-playable**, and **Admins**, with additional **Bosses** and **Map artwork** tabs. The Players and Non-playable tabs share a limit of 60 appearances. An appearance available to both roles counts once. The reserved administrator appearance is configured in Admins. When you name a new player, non-playable, or boss appearance or add a map, open the **Image** dropdown. Choose **Upload new image…** at the top or select artwork already in the theme. Switching tabs keeps your drafts. **Upload & save** attaches the selected files and saves all tabs together.

Under **Bosses**, give **Add a boss appearance** a name and image. It becomes a choice in the challenge editor’s **Boss appearance** dropdown and uses the challenge’s selected 1 × 1, 2 × 2 or 3 × 3 allocation. A theme supports up to 60 custom bosses in addition to the six built-in styles. Theme YAML stores their stable `boss-...` IDs and labels in `bosses`, and their images in `bossSprites`; content references that ID in `bossStyle`. A content pack used with a theme missing its custom appearance retains the reference and displays a classic fallback until that appearance is supplied or changed.

Under **Map artwork**, **Add a map location** creates a real map from a name and image. Choose **Map size** for a walkable 40 × 28, 80 × 56 or 160 × 112 grid. The new location starts with a centered spawn and no predefined building doorway. Open **Edit ground, spawn & transport** to paint blocked areas and set the spawn. Create a transport from an accessible map to connect the new location; players can step off the destination spawn and back onto it to return. Add challenges to the location in the challenge editor. Themes support up to 200 maps, including their starting map and interiors, and up to 400 custom transports. Existing artwork assignments preserve map geometry; **Reset original artwork** remains available for replaced backgrounds. Theme packs and full backups retain the new appearances, boss IDs/images, maps, ground and transports.
