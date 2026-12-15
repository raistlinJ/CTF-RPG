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

## Optional AI designer

Offline generation works without an API key. To enable model-assisted scenery, open **AI designer → Model settings**.

1. Choose **OpenAI-compatible** for a [Chat Completions endpoint](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) or **Claude** for the [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages/create).
2. Use the suggested API URL or enter a custom base URL such as `http://127.0.0.1:1234/v1`. You can also paste a full URL ending in `/chat/completions` or `/messages`. When using Docker Desktop, use `host.docker.internal` for a provider on the host.
3. Keep **Validate SSL certificate** enabled for HTTPS. Turning it off skips certificate checks for that connection, including model discovery and generation. Only use this for a trusted test service. HTTP has no certificate check and carries keys and data in clear text.
4. Enter the API key if required. Choose **Fetch models** and search the list by typing, then select a model. You can also enter an ID directly if the provider has no model list.
5. Choose **Test connection** to send a short prompt to the selected model. The test sends no project data and may incur a small charge. **Save** applies the configuration immediately. **Cancel** leaves the saved settings unchanged.

Studio saves one configuration for the local server. A key entered here is stored in plain text in the owner-only file `~/.ctf-rpg-studio/model-settings.json` (override with `STUDIO_SETTINGS_PATH`). Compose uses the `studio-settings` volume. Saved keys stay out of browser storage, settings responses and game exports. Changing the URL or provider requires a new key if authentication is needed.

For environment-based defaults set `STUDIO_AI_PROVIDER` (`openai` or `claude`), `STUDIO_AI_URL`, `STUDIO_AI_MODEL` and optionally `STUDIO_AI_KEY`. Restart Studio after changing environment variables. Saved settings take precedence. An environment key retained through the dialog stays in the environment and only applies to that same URL and provider.

Under **AI designer**, try “Give this room warm lighting and replace the barrels with plants.” Studio sends your instruction, a walkability grid, marker categories and coordinates, allowed prop positions and current scenery. Marker positions include hidden artifacts. Use a trusted endpoint and keep secrets out of instructions. No game ZIP, flags, challenge text, dialogue, artwork or player records are included. The API key stays on the Studio server.

The selected model must return a JSON scene as text. Studio allows one retry for malformed scenes and a 45-second timeout per request. Whole-world generation processes one room at a time. You can cancel or discard a preview. Requests already sent may incur charges.

## Format and limitations

- The game ZIP retains the standard `quest-game` manifest. Its optional `theme.studio` field stores version 1, a scene per map, preset palettes, brightness and placements from seven built-in scenery props. Optional `designs` entries identify player roles, characters, challenges, bosses and hidden artifacts by type and ID. Gameplay rules, characters, artwork, music, videos and bundled files remain in their original game fields. Legacy export omits the Studio field.
- 3D scenes use stylized models. The editor derives geometry from authored tiles and obstacles. It does not reconstruct meshes from background art. The AI can arrange scenery and lighting or configure the built-in character and object models. It cannot add scripts, change objectives or place obstacles on walkable paths.
- Route checks use each room’s spawn, travel links, keys, incantations, interaction distances and prerequisites. They assume all dialogue endings and available rewards can be obtained. They do not simulate mutually exclusive choices, live solve limits, individual account state or access to external VM files. Test the finished game before an event.
- Changes move between Studio and the game through exports. There is no live synchronization. If the map layout changes, reimport the latest game export and review its scenes. Props that no longer fit are filtered out.

## Verification

Run `npm --prefix studio test` for conversion, asset, route and model checks. For the browser round trip, run `cd studio`, then `npx playwright install chromium` and `npm run test:browser`. The browser test uses a temporary settings file, a local mock endpoint and the repository’s paired student adventure packs.
