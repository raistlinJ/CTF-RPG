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
4. Inspect route warnings and choose **Walk through**. Drag to turn, scroll to zoom, move with WASD or arrow keys, press **Enter** to inspect a nearby challenge or talk to a character, and press **Esc** to leave. Lock bypasses stay in the preview. This is an author walkthrough with no grading or score changes.
5. Choose **Export → Download 3D game ZIP**. The ZIP is also your editable project. Save before closing the tab. The project stays in browser memory and includes private challenge answers. Keep exports with trusted organizers.
6. On a test server running this branch, import the game ZIP through **Import & backup**. The normal game import checks for existing player appearances and grading conflicts still apply. In the game, select **Third-person 3D**, then press **Enter** to search or use **Search nearby**. Switching views preserves location and progress. Older CTF-RPG versions can use **Download classic ZIP without 3D**.

In both the walkthrough and the third-person game, objects between you and the camera fade so you can see your character. The camera eases closer to clear tall obstacles and returns to your chosen zoom as the view clears. Faded objects still follow the same collision and interaction rules.

### Play in Third-person 3D

In the hosted game, **Third-person 3D** fills the browser window. Use the expand icon in the top toolbar to enter browser fullscreen where available. Press **Esc** to leave browser fullscreen or choose **Classic 2D** to switch back to the map.

- Hold WASD or the arrow keys to walk continuously, combine directions to move diagonally and hold **Shift** to run. Release to stop anywhere. The mint square under your feet is the tile used for searches, hidden artifacts and doors. On touchscreens, hold a directional button to move.
- Drag to look around, scroll to zoom and press **Enter** to search. Click a player or their floating username to open their card and see available messaging options.
- Press **B** or select the music note to dance solo for five seconds. On a new solve, the solver spins and teammates join in with a jumping cheer or disco steps. Other players in the room can watch. Walking takes priority, and reduced motion skips the spin and softens the jumps.
- Press **R**, click the smiley, or select your own character to react. Choose 👋, 👍, 👎, 😮 or 😢 with a click or keys **1–5**. Your reaction floats above your head for five seconds. Use another player’s card for user or team emoji messages.
- Choose **Nearby** or **Team** in the lower-left feed or composer. Press **T** or click the message icon to write in the selected channel. Select an emoji to insert it, press **Enter** to send or **Esc** to cancel.
- **Nearby** reaches eligible players within five squares in your room. They see typing dots and an eight-second speech bubble. **Team** reaches teammates in every room through your existing team conversation. Team drafts and text stay out of public bubbles. **R** still reacts publicly.
- Each feed shows up to 50 messages. Scroll up to pause, select **Latest** to catch up or use the chevron to collapse the feed. Badges count new messages per channel. Dotted lines briefly connect visible senders and recipients. Use **M** for the full inbox.
- Mint labels with a group icon mark teammates. Violet labels show other players and their team names when visible. Blue shields identify instructors. A gold crown marks the leading team. When your team leads, the crown also appears beside your journal. If several explorers share one square, click a name or avatar to see the full list.
- Press **I** for inventory or **M** for messages. Select the player and score panel to review your journal. The room name, coordinates and number of visible players appear at the top left.
- **You** shows points from solves credited to you. **Team** shows the current standings total, including team bonuses and hint costs, when team scores are visible. The journal still shows the shared expedition balance available for hints.
- Each 3D client sends lightweight position updates while moving. Other players follow short walkable paths between updates. Long jumps and disconnected routes reset to the latest reported tile. Visibility rules, collision and challenge checks still use the game map.

### Set the world boundary

Select a map and open **Inspector → World boundary**. If an object is selected, click **Environment** first. Choose a setting for each room.

- **Interior** adds upper walls, vents, ceiling panels and overhead lights. The roof stays open in the editor. In third person the upper panels extend as the camera rises to keep the player visible.
- **Daylight**, **Sunset** and **Night** add a fenced park, grassy ground, trees, hills and a sky. The time of day changes the lighting. Switch to **Walk through** for the full landscape. Try the Bio Lab and Signal Tower in the built-in sample.
- **Upload panorama** replaces the outdoor sky and distant landscape with your image. For a seamless view use a 2:1 equirectangular panorama in JPEG, PNG or WebP format, up to 8 MB and 8192 × 4096 pixels. The chosen outdoor preset still controls the lighting. **Interior** keeps the image for later. **Remove panorama** clears it from that room.

Previously saved scenes without a boundary use daylight for outdoor names such as “City Park” or “Rose Garden” and an interior elsewhere. The setting only changes visuals. It leaves the original walkable tiles, doors, props and challenge locations intact. Local generation keeps the boundary. The AI designer can change the preset but never receives the panorama or its path. Export a 3D game ZIP to keep your selections and images. Classic export omits 3D-only backgrounds.

### Camera and movement

The camera starts in **Auto**. It rises, pulls back, and looks ahead as you move. When you stop, the camera waits a moment, then slowly swings behind your character. Moving again or dragging interrupts the turn. Your tilt and zoom stay where you set them. With reduced motion enabled on your device, it starts in **Manual** until you choose Auto. While you move, the camera keeps its heading unless you drag. Drag to rotate or tilt and scroll to zoom. The compass shows the nearest cardinal direction and its mint pointer marks north.

Select **Auto** beside the compass to switch to **Manual** for fixed framing. Both modes fade obstructions and remember your chosen viewing angle as you walk. Each site saves your camera mode in the browser. Multiplayer movement is relative to the screen, even at diagonal camera angles. Studio’s walkthrough uses the nearest cardinal direction for its single-tile steps.

Floating labels show nearby portal destinations. Gold locks mark closed routes. A purple arrow shows the way back to the room you came from.

## Test inventory and progression in Walk through

- Press **Enter** near a challenge and choose **Simulate solve**. This grants its full rewards once and satisfies prerequisites. Choosing **Continue exploring** skips the solve. Dialogue endings can also unlock later interactions.
- Press **I** or click **Inventory** to review reusable keys, incantations and discovered artifacts. Inspect hidden artifacts on their exact tile. Expand an artifact in the backpack to reread its last message.
- At a locked route, choose a key or select or type the incantation. For a shortcut, turn on **Test with all rewards** to borrow every visible challenge reward or choose **Bypass lock for preview** at one route. Turning off borrowed rewards keeps earned items and open routes.
- Try the sample by selecting **Server Vault → Walk through**. Move forward twice, inspect **Access code** and simulate a solve. Continue forward to the lock, select the blue key and choose **Use selected key** to enter Signal Tower.
- Progress stays in this tab across rooms and preview sessions. **Inventory → Reset preview → Reset and restart** clears preview progress and returns to the starting room. Loading an adventure or reloading the page also clears it. Preview items, solves and unlocks never enter the ZIP or the live game.

## Design characters and interactive objects

1. Open **Asset designer**, or select an object in **Scene objects** and choose **Edit appearance**. Select **Player spawn** to edit player roles. On narrow screens, open the inspector and choose **Design characters & objects**.
2. Choose a role or object in **Game asset**. Drag the preview to rotate, scroll to zoom and use **Customize** to choose clothing, hair, expression, proportions, accessories, equipment, idle movement and colors. For objects choose a model, motion, orientation and colors. Players use the saved 3D design for their existing hero across rooms.
3. Use **Apply suggestion** for the displayed proposal, or **Fill missing designs offline** to propose designs for the rest of the adventure. Studio matches object names to presets locally. It preserves existing designs when filling gaps. **Use original** removes a custom appearance and restores the game’s built-in marker or avatar.
4. Under **Design with AI**, choose a single asset, every asset in its category, or the entire cast and all interactive objects. Try “Dress researchers in white coats with teal badges. Use slate equipment with matching teal screens.” The whole-game option replaces prior designs with a coordinated set based on local suggestions. It groups similar assets and requests up to six designs at a time. The model receives the instruction, generic categories and appearance settings. Names, IDs, dialogue, flags and game files stay local.
5. Review starred assets in the dropdown and adjust any proposal by hand. **Cancel** discards all drafts. **Apply changes** records the batch as one undo step. Export a **3D game ZIP** to save.

Appearance changes have no effect on grading, collision, dialogue or interaction distances. Lit platforms identify challenges. Boss models keep their original footprint. Hidden artifacts appear in the editor, then in the walkthrough after inspection and in the game after activation. Classic 2D sprites and original media are unchanged.

## Use your own 3D models

1. Open **Asset library → Models → Import GLB**. Choose a binary glTF 2.0 model with its textures and animations embedded. To try a starter without an existing file, run Studio natively and choose **Asset library → Blender → Field terminal → Build in Blender**.
2. Drag to rotate the preview and scroll to zoom. Choose **Assign to → All rooms · Every console** to replace all consoles, or select a specific tile in the current room. You can also assign a model to a player role, character, challenge, boss or artifact. Adjust scale, rotation, height and offsets. Choose a looping clip or **Still** for animated models.
3. Click **Assign model**. Use **Update fit** to keep adjustments before switching targets. An individual placement overrides a scenery type. A library assignment overrides the built-in appearance from **Asset designer**. Use **Unlink** to return to the underlying appearance. Tile assignments stay at their coordinates if you regenerate a room.
4. Click **Save library** and **Walk through**. Verify larger models leave the path and nearby clues visible. The original tiles still control movement, collision and interaction. Save the project with **Export → Download 3D game ZIP**. It includes unassigned library items too. To remove a file, unlink all its assignments and click **Remove**.

Use triangle meshes up to 16 MB and 150,000 triangles per file. Keep frequently repeated props small. Use embedded PNG, JPEG or WebP textures, up to 32 per model. Disable Draco, Meshopt, GPU instancing, sparse accessors and external references when exporting. The library holds up to 128 unique files within the normal game ZIP limit. Model files are game assets, so keep answers and private information out of their metadata.

### Build with Blender

Use the native Studio server on the same computer as Blender for these options. The default Docker container can import GLB files but cannot reach the host Blender installation. Players only need the game ZIP imported on the server.

- **Test Blender** checks the local executable. Studio looks in the standard macOS application location or uses `blender` on PATH elsewhere. For other locations set `STUDIO_BLENDER_PATH` to the executable before starting Studio. Tested with Blender 5.1.1.
- **Build in Blender** creates a field terminal, pulse reactor or archive vault in a temporary background session. It works offline and leaves your open Blender project alone.
- For **Generate with AI**, configure **AI designer → Model settings**, then describe the changes in the Blender tab. Try “Replace the terminal screen with two amber screens and add a brass frame.” The provider receives the instruction and a list of shapes and materials. Studio validates the returned list and builds it using a fixed Blender script. **Refine last build** starts from the most recent shape list in this dialog. Closing the dialog discards the shape list. The resulting GLB remains available after saving the library.
- To bring in an existing selection, start the [Blender Lab MCP add-on](https://www.blender.org/lab/mcp-server/) in Blender. Use Object Mode and select the objects, including any required armature. In Studio’s Blender tab enter the add-on port (default `9876`), click **Test connection**, then **Import selection**. Studio talks directly to the add-on on loopback, using fixed commands for status and GLB export. Keep the add-on local and stop it when finished. Import again after editing in Blender to get a new snapshot.

## Optional AI designer

Offline generation works without an API key. To enable model-assisted scenery, open **AI designer → Model settings**.

1. Choose **OpenAI-compatible** for a [Chat Completions endpoint](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) or **Claude** for the [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages/create).
2. Use the suggested API URL or enter a custom base URL such as `http://127.0.0.1:1234/v1`. You can also paste a full URL ending in `/chat/completions` or `/messages`. When using Docker Desktop, use `host.docker.internal` for a provider on the host.
3. Keep **Validate SSL certificate** enabled for HTTPS. Turning it off skips certificate checks for that connection, including model discovery and generation. Only use this for a trusted test service. HTTP has no certificate check and carries keys and data in clear text.
4. Enter the API key if required. Choose **Fetch models** and search the list by typing, then select a model. You can also enter an ID directly if the provider has no model list.
5. Choose **Test connection** to send a short prompt to the selected model. The test sends no project data and may incur a small charge. **Save** applies the configuration immediately. **Cancel** leaves the saved settings unchanged.

Studio saves one configuration for the local server. A key entered here is stored in plain text in the owner-only file `~/.ctf-rpg-studio/model-settings.json` (override with `STUDIO_SETTINGS_PATH`). Compose uses the `studio-settings` volume. Saved keys stay out of browser storage, settings responses and game exports. Changing the URL or provider requires a new key if authentication is needed.

For environment-based defaults set `STUDIO_AI_PROVIDER` (`openai` or `claude`), `STUDIO_AI_URL`, `STUDIO_AI_MODEL` and optionally `STUDIO_AI_KEY`. Restart Studio after changing environment variables. Saved settings take precedence. An environment key retained through the dialog stays in the environment and only applies to that same URL and provider.

Under **AI designer**, try “Give this room warm lighting and replace the barrels with plants.” Studio sends your instruction, a walkability grid, marker categories and coordinates, allowed prop positions, boundary preset and current scenery. Marker positions include hidden artifacts. Use a trusted endpoint and keep secrets out of instructions. No game ZIP, flags, challenge text, dialogue, artwork or player records are included. The API key stays on the Studio server.

The selected model must return a JSON scene as text. Studio allows one retry for malformed scenes and a 45-second timeout per request. Whole-world generation processes one room at a time. You can cancel or discard a preview. Requests already sent may incur charges.

## Format and limitations

- The game ZIP retains the standard `quest-game` manifest. Its optional `theme.studio` field stores version 1, a scene per map, preset palettes, brightness and placements from seven built-in scenery props. Optional `designs` entries identify player roles, characters, challenges, bosses and hidden artifacts by type and ID. The optional `library` holds model names, file paths and per-target transforms. Gameplay rules, characters, artwork, music, videos and bundled files remain in their original game fields. Legacy export omits the Studio field.
- 3D scenes use stylized models. The editor derives geometry from authored tiles and obstacles. It does not reconstruct meshes from background art. The AI can arrange scenery and lighting or configure the built-in character and object models. The Blender tab can generate new models from simple shapes. It cannot add scripts, change objectives or place obstacles on walkable paths.
- Route checks use each room’s spawn, travel links, keys, incantations, interaction distances and prerequisites. They assume all dialogue endings and available rewards can be obtained. They do not simulate mutually exclusive choices, live solve limits, individual account state or access to external VM files. Test the finished game before an event.
- Changes move between Studio and the game through exports. There is no live synchronization. If the map layout changes, reimport the latest game export and review its scenes. Props that no longer fit are filtered out.

## Verification

Run `npm --prefix studio test` for conversion, asset, route and model checks. Set `STUDIO_TEST_BLENDER=1` to also build all three native starter models. For the browser round trip, run `cd studio`, then `npx playwright install chromium` and `npm run test:browser`. The browser test uses a temporary settings file, a local mock endpoint and the repository’s paired student adventure packs.
