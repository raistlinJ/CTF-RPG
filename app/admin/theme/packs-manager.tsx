"use client";
import AdminHeader from "../admin-header";
import { THEME_PACK_LIMIT, CONTENT_PACK_LIMIT, GAME_PACK_LIMIT } from "@/lib/pack-limits.mjs";
import { useCallback, useEffect, useState } from "react";
import ThemeNav from "./theme-nav";
import DataNav from "../data-nav";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
type PackKind = "theme" | "content" | "game";
type State = {
  theme: {
    title: string;
    world: { maps: { id: string; name: string }[] };
    characters: { id: string; name: string }[];
  };
  themeRevision: number;
  contentRevision: number;
  challengeCount: number;
  presets: {
    id: string;
    title: string;
    description: string;
    preview: string;
    locations: string[];
    demoCount: number;
    demoDescription?: string;
    contentLabel?: string;
  }[];
};
type Placement = {
  kept: number;
  moved: {
    id: string;
    object: string;
    from: { map: string; x: number; y: number };
    to: { map: string; x: number; y: number };
  }[];
  excluded: { id: string; object: string }[];
};
export default function PacksAdmin({ section = "import-export" }: { section?: "import-export" | "library" }) {
  const [state, setState] = useState<State | null>(null),
    [game, setGame] = useState<File | null>(null),
    [includeStored, setIncludeStored] = useState(false),
    [theme, setTheme] = useState<File | null>(null),
    [content, setContent] = useState<File | null>(null),
    [paired, setPaired] = useState<File | null>(null),
    [fileInputKey, setFileInputKey] = useState(0),
    [pending, setPending] = useState<PackKind | null>(null),
    [overflow, setOverflow] = useState<Placement | null>(null),
    [result, setResult] = useState<Placement | null>(null),
    [preparingPreset, setPreparingPreset] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const r = await fetch("/api/admin/packs"),
      d = (await r.json()) as State & { error?: string };
    if (!r.ok) throw Error(d.error || "Administrator access required.");
    setState(d);
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [load]);
  async function apply(dropOverflow = false) {
    if (!pending || !state) return;
    setBusy(true);
    setError("");
    setMessage("");
    const form = new FormData();
    const file = {game, theme, content}[pending];
    if (!file) { setBusy(false); return; }
    form.set("file", file);
    if (pending === "theme" && paired) form.set("content", paired);
    if (dropOverflow) form.set("dropOverflow", "true");
    form.set("themeRevision", String(state.themeRevision));
    form.set("contentRevision", String(state.contentRevision));
    let awaitingDecision = false;
    try {
      const r = await fetch("/api/admin/packs?kind=" + pending, {
          method: "POST",
          body: form,
        }),
        d = (await r.json()) as {
          error?: string;
          needsDecision?: boolean;
          placement?: Placement;
        };
      if (!r.ok) throw Error(d.error || "Could not import pack.");
      if (d.needsDecision && d.placement) {
        awaitingDecision = true;
        setOverflow(d.placement);
        return;
      }
      setResult(d.placement || null);
      setOverflow(null);
      await load();
      setGame(null);
      setTheme(null);
      setContent(null);
      setPaired(null);
      setFileInputKey((key) => key + 1);
      setMessage(
        "Import complete. Reload the game and map editor to use the updated packs.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (!awaitingDecision) {
        setPending(null);
        setOverflow(null);
      }
    }
  }
  async function preparePreset(id: string, demo = false) {
    setPreparingPreset(id);
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        "/api/admin/packs?kind=theme&preset=" + encodeURIComponent(id) + (demo ? "&demo=true" : ""),
      );
      if (!r.ok) {
        const d = (await r.json()) as { error?: string };
        throw Error(d.error || "Could not load theme.");
      }
      setTheme(
        new File([await r.blob()], id + ".zip", { type: "application/zip" }),
      );
      if (demo) {
        const contentResponse = await fetch("/api/admin/packs?kind=content&preset=" + encodeURIComponent(id));
        if (!contentResponse.ok) throw Error("Could not load matching challenges.");
        setPaired(new File([await contentResponse.blob()], id + "-demo-content.zip", {type:"application/zip"}));
      } else setPaired(null);
      setOverflow(null);
      setPending("theme");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPreparingPreset(null);
      setBusy(false);
    }
  }
  function choose(input: HTMLInputElement, set: (f: File | null) => void, kind: PackKind) {
    const file = input.files?.[0];
    const limit = {theme: THEME_PACK_LIMIT, content: CONTENT_PACK_LIMIT, game: GAME_PACK_LIMIT}[kind];
    setError("");
    if (file && file.size > limit) {
      input.value = "";
      set(null);
      setError(`The ${kind} ZIP must be at most ${limit / 1048576} MB.`);
    } else set(file || null);
  }
  return (
    <main className="admin-studio">
      <AdminHeader active={section === "library" ? "theme" : "data"} />
      <section className="admin-workspace">
        {section === "library" ? <ThemeNav active="library" /> : <DataNav active="packs" />}
        <div className="roster-heading">
          <div>
            <span className="eyebrow">ADMIN STUDIO</span>
            <h1>{section === "library" ? "Theme library" : "Import & backup"}</h1>
            <p>{section === "library" ? "Choose a ready-made world for your challenges." : "Save the whole game, import a new world or challenge set, or export reusable packs."}</p>
          </div>
          {state && section === "library" && (
            <a className="secondary-button" href="/api/admin/backup">
              Full backup
            </a>
          )}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {message &&
          result &&
          (result.moved.length > 0 || result.excluded.length > 0) && (
            <section aria-label="Placement report">
              <p>
                {result.kept} challenges placed · {result.moved.length} moved ·{" "}
                {result.excluded.length} excluded.
              </p>
              <details>
                <summary>View placement changes</summary>
                <ul>
                  {result.moved.map((c) => (
                    <li key={c.id}>
                      {c.object} ({c.id}): {c.from.map} ({c.from.x}, {c.from.y})
                      → {c.to.map} ({c.to.x}, {c.to.y})
                    </li>
                  ))}
                  {result.excluded.map((c) => (
                    <li key={c.id}>
                      Excluded: {c.object} ({c.id})
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          )}
        {loading ? (
          <p>Loading packs…</p>
        ) : !state ? (
          <a href="/admin">Sign in as an admin</a>
        ) : (
          <>
            {section === "library" && state.presets?.map((p) => (
              <section className="preset-card" key={p.id}>
                <img src={p.preview} alt={p.title + " world preview"} />
                <div>
                  <span className="eyebrow">ADVENTURE THEME</span>
                  <h2>{p.title}</h2>
                  <p>{p.description}</p>
                  <p>
                    {p.locations.join(" · ")}
                  </p>
                  <div className="admin-actions">
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => void preparePreset(p.id)}
                    >
                      {preparingPreset === p.id
                        ? "Preparing theme…"
                        : "Use this theme"}
                    </button>
                    <a
                      className="secondary-button"
                      href={"/api/admin/packs?kind=theme&preset=" + p.id}
                    >
                      Download theme ZIP
                    </a>
                  </div>
                  {p.demoCount > 0 && <>
                    <div className="admin-actions">
                      <button className="secondary-button" disabled={busy} onClick={() => void preparePreset(p.id, true)}>{p.contentLabel === "assignment" ? "Load assignment" : "Load demo adventure"}</button>
                      <a className="secondary-button" href={"/api/admin/packs?kind=theme&preset=" + p.id + "&demo=true"}>{p.contentLabel === "assignment" ? "Assignment theme ZIP" : "Demo theme ZIP"}</a>
                      <a className="secondary-button" href={"/api/admin/packs?kind=content&preset=" + p.id}>{p.contentLabel === "assignment" ? "Assignment content ZIP" : "Demo content ZIP"}</a>
                    </div>
                    {p.demoDescription ? <p>{p.demoDescription}</p> : <p><strong>{p.demoCount} beginner examples</strong> · 1×1, 2×2, and 3×3 bosses · keys and incantations · locked routes · hints and files · instructor reflection. One example starts hidden.</p>}
                    <small>{p.contentLabel === "assignment" ? "Load assignment" : "Load demo adventure"} replaces the world and challenges together after confirmation. Accounts and recorded scores stay saved. Use this theme changes only the world.</small>
                  </>}
                  {preparingPreset === p.id && (
                    <p role="status">
                      Loading the theme. A confirmation will appear when it is
                      ready.
                    </p>
                  )}
                  <small>
                    Changes the world and explorers. Your current questions,
                    accounts, and scores stay saved.
                  </small>
                </div>
              </section>
            ))}
            {section === "import-export" && <div className="pack-page">
              <section className="pack-backup" aria-labelledby="full-backup-title">
                <div>
                  <span className="eyebrow">SAVE EVERYTHING</span>
                  <h2 id="full-backup-title">Full backup</h2>
                  <p>Save the game, theme, challenges, all saved media and attachments, accounts, teams, and student progress in one ZIP. Restore instructions are included.</p>
                  <small>Keep this ZIP private. It contains account records, accepted answers, and student data.</small>
                  <label className="backup-extra-files">
                    <input type="checkbox" checked={includeStored} onChange={e => setIncludeStored(e.target.checked)} />
                    Include older files still in storage, even those removed from the game
                  </label>
                </div>
                <a className="secondary-button" href={includeStored ? "/api/admin/backup?includeStored=true" : "/api/admin/backup"}>Download full backup ZIP</a>
              </section>

              <section className="pack-section" aria-labelledby="copy-game-title">
                <div className="pack-section-heading">
                  <h2 id="copy-game-title">Copy a game</h2>
                  <p>Move the world, challenges, and local files together. Keep the ZIP private because it includes answers and hints. Use a full backup to move accounts, settings, and progress too.</p>
                </div>
                <div className="pack-grid">
                  <section className="admin-editor pack-card">
                    <h3>Export this game</h3>
                    <p>{state.theme.title} · {state.theme.world.maps.length} maps · {state.challengeCount} challenges</p>
                    <p>Includes characters, artwork, music, sound effects, unused library media, cutscenes, and challenge files. External links still need their original hosts.</p>
                    <a className="secondary-button" href="/api/admin/packs?kind=game">Export game ZIP</a>
                  </section>
                  <section className="admin-editor pack-card">
                    <h3>Import a game</h3>
                    <label className="pack-file-label">
                      Game ZIP
                      <input key={`game-${fileInputKey}`} type="file" accept=".zip,application/zip" onChange={e => choose(e.currentTarget, setGame, "game")} />
                    </label>
                    <p className="pack-impact">Replaces the world and all challenges together. Existing accounts, teams, and progress stay saved.</p>
                    <button className="primary" disabled={busy || !game} onClick={() => setPending("game")}>Review game import</button>
                  </section>
                </div>
              </section>

              <section className="pack-section" aria-labelledby="import-packs-title">
                <div className="pack-section-heading">
                  <h2 id="import-packs-title">Import separate packs</h2>
                  <p>Select a ZIP, then review what will change before applying it. Export the current pack first if you may need it again.</p>
                </div>
                <div className="pack-grid">
                  <section className="admin-editor pack-card" aria-labelledby="import-theme-title">
                    <span className="eyebrow">WORLD &amp; APPEARANCES</span>
                    <h3 id="import-theme-title">Import a theme</h3>
                    <p>Replaces maps, entrances, characters, artwork, and music. Current world: <strong>{state.theme.title}</strong> ({state.theme.world.maps.length} maps, {state.theme.characters.length} characters).</p>
                    <label className="pack-file-label">
                      Theme ZIP
                      <input key={`theme-${fileInputKey}`} type="file" accept=".zip,application/zip" onChange={(e) => choose(e.currentTarget, setTheme, "theme")} />
                    </label>
                    <label className="pack-file-label">
                      <span>Matching challenge ZIP <small>(optional)</small></span>
                      <input key={`paired-${fileInputKey}`} type="file" accept=".zip,application/zip" onChange={(e) => choose(e.currentTarget, setPaired, "content")} />
                    </label>
                    <p className="pack-impact">{paired ? "The matching ZIP will also replace the challenge collection in the same import." : "Without a matching ZIP, the current challenges stay. Their locations may move to fit the new maps."} Accounts, teams, and recorded progress stay saved.</p>
                    <button className="primary" disabled={busy || !theme} onClick={() => setPending("theme")}>Review theme import</button>
                  </section>
                  <section className="admin-editor pack-card" aria-labelledby="import-content-title">
                    <span className="eyebrow">QUESTIONS &amp; FILES</span>
                    <h3 id="import-content-title">Import challenges</h3>
                    <p>Replaces the current {state.challengeCount} challenges, including text, answers, points, hints, locations, and downloadable files. The world stays as it is.</p>
                    <label className="pack-file-label">
                      Challenge content ZIP
                      <input key={`content-${fileInputKey}`} type="file" accept=".zip,application/zip" onChange={(e) => choose(e.currentTarget, setContent, "content")} />
                    </label>
                    <p className="pack-impact">Accounts, teams, and recorded progress stay saved. Use new challenge and hint IDs for a new activity so previous awards and hint purchases remain distinct.</p>
                    <button className="primary" disabled={busy || !content} onClick={() => setPending("content")}>Review challenge import</button>
                  </section>
                </div>
                <details className="pack-details">
                  <summary>What happens if challenges do not fit on a map?</summary>
                  <p>Overlapping or invalid locations move to the nearest free, reachable tile. If there is no room, you can cancel or explicitly exclude the challenges that do not fit.</p>
                </details>
              </section>

              <section className="pack-section" aria-labelledby="export-packs-title">
                <div className="pack-section-heading">
                  <h2 id="export-packs-title">Export reusable packs</h2>
                  <p>These ZIPs are for moving a world or challenge set between games. They exclude accounts, teams, and scores.</p>
                </div>
                <div className="pack-export-grid">
                  <div className="pack-export-item">
                    <div>
                      <h3>Current theme</h3>
                      <p>{state.theme.title} · {state.theme.world.maps.length} maps · {state.theme.characters.length} characters</p>
                      <p>Includes artwork, music, and sound effects, even unassigned files in the Media Library.</p>
                    </div>
                    <a className="secondary-button" href="/api/admin/packs?kind=theme">Export theme ZIP</a>
                  </div>
                  <div className="pack-export-item">
                    <div>
                      <h3>Current challenges</h3>
                      <p>{state.challengeCount} challenges with answers, hints, local downloads, cutscenes, and uploads linked in questions or hints.</p>
                    </div>
                    <a className="secondary-button" href="/api/admin/packs?kind=content">Export content ZIP</a>
                  </div>
                </div>
                <p className="pack-note">Save changes before exporting. External HTTPS links still depend on their original hosts.</p>
              </section>
            </div>}
          </>
        )}
      </section>
      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setPending(null);
            setOverflow(null);
          }
        }}
      >
        <AlertDialogContent
          style={{
            background: "#10222c",
            color: "#e4eff1",
            maxHeight: "90vh",
            overflowY: "auto",
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {overflow
                ? "Not every challenge fits"
                : pending === "game" ? "Replace the current world and challenges?"
                : pending === "theme" ? "Apply theme import?" : "Apply challenge import?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {overflow
                ? `${overflow.kept} challenges fit; ${overflow.excluded.length} have no available reachable tile. Nothing has changed yet. Cancel to choose a larger theme or adjust your content, or explicitly import only the challenges that fit. Existing accounts, responses, and points stay saved. Keep your original content pack or export the current content before excluding questions.`
                : pending === "game"
                  ? `Import ${game?.name} with its media, files, and original challenge locations. This replaces both active packs. Current accounts, teams, settings, and progress stay saved. Download a full backup first if you want to undo this change.`
                : pending === "theme"
                  ? `Theme: ${theme?.name || "selected theme"}. This replaces the active world, characters, sprites, and music. ${paired ? `Matching challenges: ${paired.name}. This also replaces the active challenge collection.` : "The current challenges stay and may move to fit the new maps."} Accounts, teams, and recorded progress stay saved.`
                  : `Challenge content: ${content?.name || "selected content"}. This replaces the active challenge collection. The current world, accounts, teams, and recorded progress stay saved.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {overflow && (
            <div className="max-h-48 overflow-y-auto">
              <p>Questions that would be excluded:</p>
              <ul>
                {overflow.excluded.map((c) => (
                  <li key={c.id}>
                    {c.object} ({c.id})
                  </li>
                ))}
              </ul>
              <p>
                {overflow.moved.length} other questions will move automatically.
              </p>
              <a href="/api/admin/packs?kind=content">
                Export current content first
              </a>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              style={{
                background: "#57cbbb",
                color: "#07151c",
                padding: "10px 16px",
                height: "auto",
                whiteSpace: "normal",
              }}
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void apply(!!overflow);
              }}
            >
              {busy
                ? "Importing…"
                : overflow
                  ? `Import ${overflow.kept} and exclude ${overflow.excluded.length}`
                  : "Apply import"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
