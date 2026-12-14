"use client";
import AdminHeader from "../admin-header";
import FullBackupButton from "../full-backup-button";
import ImportButton, { type ImportPlan } from "../data/import-button";
import { Progress } from "@/components/ui/progress";
import { useCallback, useEffect, useState } from "react";
import ThemeNav from "./theme-nav";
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
type State = {
  theme: {
    title: string;
    world: { maps: { id: string; name: string }[] };
    characters: { id: string; name: string }[];
  };
  themeRevision: number;
  contentRevision: number;
  challengeCount: number;
  canRestore: boolean;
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
    [pending, setPending] = useState<ImportPlan | null>(null),
    [confirmation, setConfirmation] = useState(""),
    [restored, setRestored] = useState(false),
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
    form.set("file", pending.file);
    form.set("selection", pending.selection);
    if (pending.selection === "full") form.set("confirm", confirmation);
    if (pending.paired) form.set("content", pending.paired);
    if (dropOverflow) form.set("dropOverflow", "true");
    form.set("themeRevision", String(state.themeRevision));
    form.set("contentRevision", String(state.contentRevision));
    let awaitingDecision = false;
    try {
      const r = await fetch(pending.kind === "backup" ? "/api/admin/backup" : "/api/admin/packs?kind=" + pending.kind, {
          method: "POST",
          body: form,
        }),
        d = (await r.json().catch(() => {
          throw Error(r.status === 413 ? "This ZIP exceeds the upload limit on this server." : "The server did not confirm the import. Refresh to check the current game.");
        })) as {
          error?: string;
          needsDecision?: boolean;
          restored?: boolean;
          placement?: Placement;
        };
      if (!r.ok) throw Error(d.error || "Could not import pack.");
      if (d.restored) {
        setRestored(true);
        return;
      }
      if (d.needsDecision && d.placement) {
        awaitingDecision = true;
        setOverflow(d.placement);
        return;
      }
      setResult(d.placement || null);
      setOverflow(null);
      await load();
      setMessage(
        "Import complete. Reload the game and map editor to use the updated packs.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (!awaitingDecision) {
        setConfirmation("");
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
      const file = new File([await r.blob()], id + ".zip", { type: "application/zip" });
      let paired;
      if (demo) {
        const contentResponse = await fetch("/api/admin/packs?kind=content&preset=" + encodeURIComponent(id));
        if (!contentResponse.ok) throw Error("Could not load matching challenges.");
        paired = new File([await contentResponse.blob()], id + "-demo-content.zip", {type:"application/zip"});
      }
      setOverflow(null);
      setPending({kind:"theme", file, paired, selection:paired ? "game" : "theme"});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPreparingPreset(null);
      setBusy(false);
    }
  }
  const full = pending?.selection === "full";
  return (
    <main className="admin-studio">
      <AdminHeader active={section === "library" ? "theme" : "data"} />
      <section className="admin-workspace">
        {section === "library" && <ThemeNav active="library" />}
        <div className="roster-heading">
          <div>
            <span className="eyebrow">ADMIN STUDIO</span>
            <h1>{section === "library" ? "Theme library" : "Import & backup"}</h1>
            <p>{section === "library" ? "Choose a ready-made world for your challenges." : "Choose what to import or export, from individual packs to a full backup."}</p>
          </div>
          {state && section === "library" && (
            <FullBackupButton />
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
        {restored ? (
          <section className="transfer-panel" role="status">
            <div><h2>Full backup restored</h2><p>Everyone has been signed out. Use your current administrator password to sign back in.</p></div>
            <a className="primary" href="/admin">Sign in again</a>
          </section>
        ) : loading ? (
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
            {section === "import-export" && <section className="transfer-panel">
              <div>
                <span className="eyebrow">CURRENT GAME</span>
                <h2>{state.theme.title}</h2>
                <p>{state.theme.world.maps.length} maps · {state.theme.characters.length} characters · {state.challengeCount} challenges</p>
              </div>
              <div className="admin-actions">
                <ImportButton canRestore={state.canRestore} review={setPending} />
                <FullBackupButton choose />
              </div>
            </section>}
          </>
        )}
      </section>
      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setConfirmation("");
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
                : full ? "Restore full backup?"
                : pending?.selection === "game" ? "Replace the world and challenges?"
                : pending?.selection === "theme" ? "Replace the world and media?" : "Replace the challenges?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {overflow
                ? `${overflow.kept} challenges fit and ${overflow.excluded.length} have no reachable tile. Nothing has changed yet. Cancel to adjust your selection or import only the challenges that fit.`
                : full
                  ? `Restoring ${pending?.file.name} replaces the world, challenges, accounts, teams, messages, settings and progress. Everyone will be signed out. Your administrator login and installed application stay in place. Save a backup first if you need to undo this.`
                  : `Import ${pending?.file.name}${pending?.paired ? " and " + pending.paired.name : ""}. ${pending?.selection === "theme" ? "Current challenges may move to fit the new maps." : pending?.selection === "content" ? "The current world stays in place." : "Both the current world and challenges will be replaced."} Accounts, teams and recorded progress stay saved.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {full && <label className="transfer-file">Type RESTORE to confirm replacement
            <input autoComplete="off" disabled={busy} value={confirmation} onChange={e => setConfirmation(e.target.value)} />
          </label>}
          {busy && <Progress className="backup-progress" value={null} aria-label="Importing ZIP" />}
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
              disabled={busy || (full && confirmation !== "RESTORE")}
              onClick={(e) => {
                e.preventDefault();
                void apply(!!overflow);
              }}
            >
              {busy
                ? "Importing…"
                : overflow
                  ? `Import ${overflow.kept} and exclude ${overflow.excluded.length}`
                  : full ? "Restore full backup" : "Apply import"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
