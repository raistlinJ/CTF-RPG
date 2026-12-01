# Importable CTF-RPG packs

Copyright © 2026 Jaime C Acosta.

Each theme has a reusable theme ZIP and a paired demo adventure:

Environment Development adds an assignment-specific pack: `environment-development.zip` is the orbital commissioning deck; `environment-development-demo-theme.zip` and `environment-development-demo-content.zip` load its ten sequential CTFd-export challenges and original exercise PDF. The library action is **Load assignment**. See [the assignment guide](../themes/environment-development/README.md) for progression and conversion details, including two regex alternatives retained as metadata. Content contains instructor answers.

**Student Developer Branches** reuses Doom holiday maps for a shared hub, six student branches (MK, AA, JM, HT, AY, JA), and a Misc branch marked **MSC** on the hub. Each branch has its own entry map and eight additional maps. Import `student-branches-theme.zip` with `student-branches-content.zip` as the **Matching content ZIP** to start with an empty challenge catalog. This theme requires a version that supports its 64 maps and transport labels.

Dynamic SRE Part 1 adds **Breakpoint Rebellion**: `dynamic-sre-part1.zip` contains a four-floor reverse-engineering tower with binary artwork and a congratulations room at the top; `dynamic-sre-part1-demo-theme.zip` and `dynamic-sre-part1-demo-content.zip` load nine sequential CTFd-export challenges, 37 points, five free hints, and the original exercise PDF. Use **Load assignment** in Theme library. See [the Dynamic SRE guide](../themes/dynamic-sre-part1/README.md) for source preservation, answer case rules, and progression. Content contains instructor answers.

- `north-pole.zip` and `agentic-circuit.zip` contain the theme manifest, maps, sprites, MIDI music, sound effects, and default sound assignments. They contain no challenges or student progress.
- `halloween.zip` contains the Halloween Hollow world, three heroes, a guide and boss appearance, MIDI music, and sound effects. Like the other reusable theme ZIPs, it has no demo content.
- `doom-holiday.zip` contains **Doom’s Winter Dominion**: 25 character appearances, seventeen holiday Latverian maps, branching dialogue, an invisible gift, three original MIDI tracks, and event sounds. Its paired `doom-holiday-demo-theme.zip` and `doom-holiday-demo-content.zip` add a 15-challenge holiday CTF with three bosses, six evidence downloads, emoji discovery, key-locked routes, and an instructor debrief. See [the Doom holiday guide](../themes/doom-holiday/README.md).
- `solstice-vanguard.zip` contains the original Solstice Vanguard holiday superhero world, three heroes, a guide and boss appearance, MIDI music, and sound effects. It has no demo content.
- `north-pole-demo-theme.zip`, `agentic-circuit-demo-theme.zip`, `halloween-demo-theme.zip`, and `solstice-vanguard-demo-theme.zip` add matching demo routes and progression.
- The four legacy themes’ corresponding `*-demo-content.zip` files contain practice challenges, answers, downloads, and two short MP4 cutscenes per theme. Keep these files private if you plan to reuse their answers.

Import packs through **Manage → Import & backup → Theme, content & backups**. Select a demo theme and its **Matching content ZIP** together. See the [North Pole](../themes/north-pole/README.md), [Agentic Circuit](../themes/agentic-circuit/README.md), [Halloween Hollow](../themes/halloween/README.md), and [Solstice Vanguard](../themes/solstice-vanguard/README.md) guides.

Source manifests live in `themes/`; media files live in `public/`. After editing source manifests or assets, run `npm run themes:build` to regenerate the ZIPs and runtime demo JSON. To regenerate the existing themes' WAV effects, run `node scripts/generate-theme-sounds.mjs` first. For Halloween music and effects, run `node scripts/generate-halloween-audio.mjs`. For Solstice Vanguard music and effects, run `node scripts/generate-solstice-audio.mjs`. To regenerate the MP4 demo cutscenes, install `ffmpeg` and run `node scripts/generate-demo-videos.mjs` first. Media scripts overwrite their generated files.
