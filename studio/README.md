# CTF-RPG Studio

Studio is a local editor for organizers. It turns an exported adventure into a playable 3D version using the same map coordinates, collision rules and interactions as CTF-RPG. It starts with the Helix Research Station sample. The game and editor share a Three.js renderer.

## Run locally

From the repository root, run `docker compose -f compose.studio.yaml up --build` and open [Studio](http://127.0.0.1:4176). The Studio service runs independently of the game server and its database.

For a native install, use Node 22.13+ or Node 24. Install both sets of dependencies since shared modules live in the parent directory.

```sh
npm ci
npm --prefix studio ci
npm --prefix studio run build
npm --prefix studio start
```

For development use `npm --prefix studio run dev` and open the local URL it prints. Keep Studio on loopback. It is a single-user tool with no login. WebGL 2 enables 3D. Blueprint editing remains available without WebGL.

## Convert an adventure

1. In the game administrator’s **Import & backup** page, export the game with its world, challenges and assets. Keep a copy of that ZIP. A full server backup includes accounts and is rejected by Studio.
2. Click **Import** in Studio. Select the game ZIP, or select the matching theme and challenge content ZIPs together. Existing scenes reopen for editing. New scenes are built locally.
3. Switch between **Blueprint** and **3D view**. Drag to orbit, Shift-drag to pan and scroll to zoom. Click an obstacle tile to place or rotate scenery. Choose **Generate** for one room or the entire adventure. Review the rooms before applying. The editor retains 30 undo steps.
4. Inspect route warnings and choose **Walk through**. Drag to turn, move with WASD or arrow keys, press **Enter** to inspect a nearby challenge or talk to a character, and press **Esc** to leave. Lock bypasses stay in the preview. This is an author walkthrough with no grading or score changes.
5. Choose **Export → Download 3D game ZIP**. The ZIP is also your editable project. Save before closing the tab. The project stays in browser memory and includes private challenge answers. Keep exports with trusted organizers.
6. On a test server running this branch, import the game ZIP through **Import & backup**. The normal game import checks for existing player appearances and grading conflicts still apply. In the game, select **Third-person 3D**, then press **Enter** to search or use **Search nearby**. Switching views preserves location and progress. Older CTF-RPG versions can use **Download classic ZIP without 3D**.

## Optional AI designer

Offline generation requires no key. For AI changes, set the following environment variables before starting Studio. For example, a local chat completions service could use these settings.

```sh
export STUDIO_AI_URL=http://127.0.0.1:1234/v1/chat/completions
export STUDIO_AI_MODEL=your-model
npm --prefix studio start
```

Set `STUDIO_AI_KEY` in the server environment if the provider needs a bearer token. For Docker Desktop, use `host.docker.internal` to reach a host service from the container. Restart Studio after changing the environment.

Under **AI designer**, try “Give this room warm lighting and replace the barrels with plants.” Studio sends your instruction, a walkability grid, marker categories and coordinates, allowed prop positions and current scenery. Marker positions include hidden artifacts. Use a trusted endpoint and keep secrets out of instructions. No game ZIP, flags, challenge text, dialogue, artwork or player records are included. The API key stays on the Studio server.

The endpoint must support OpenAI-compatible chat completions and return a JSON scene in `choices[0].message.content`. Studio allows one retry for malformed scenes and a 45-second timeout per request. Whole-world generation processes one room at a time. You can cancel or discard a preview. Requests already sent may incur charges.

## Format and limitations

- The game ZIP retains the standard `quest-game` manifest. Its optional `theme.studio` field stores version 1, a scene per map, preset palettes, brightness and placements from seven built-in procedural props. Gameplay rules, characters, artwork, music, videos and bundled files remain in their original game fields. Legacy export omits the Studio field.
- 3D scenes use stylized models. The editor derives geometry from authored tiles and obstacles. It does not reconstruct meshes from background art. The AI can arrange scenery and lighting within these constraints. It cannot add scripts, change objectives or place obstacles on walkable paths.
- Route checks use each room’s spawn, travel links, keys, incantations, interaction distances and prerequisites. They assume all dialogue endings and available rewards can be obtained. They do not simulate mutually exclusive choices, live solve limits, individual account state or access to external VM files. Test the finished game before an event.
- Changes move between Studio and the game through exports. There is no live synchronization. If the map layout changes, reimport the latest game export and review its scenes. Props that no longer fit are filtered out.

## Verification

Run `npm --prefix studio test` for conversion, asset, route and model checks. For the browser round trip, run `cd studio`, then `npx playwright install chromium` and `npm run test:browser`. The test uses a local mock endpoint and the repository’s paired student adventure packs.
