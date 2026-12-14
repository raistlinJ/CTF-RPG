"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import TransferOptions, { gameSelection, selectedKind } from "./data/transfer-options";
import { Progress } from "@/components/ui/progress";

type BackupState =
  | { phase: "choose" }
  | { phase: "preparing" }
  | { phase: "downloading"; loaded: number; total: number }
  | { phase: "ready"; url: string; filename: string; size: number }
  | { phase: "error"; message: string };

function ElapsedTime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} elapsed
    </span>
  );
}

function size(bytes: number) {
  return (bytes / 1_000_000).toFixed(1) + " MB";
}

function release(url: string) {
  // A browser may still be opening its save dialog when the modal closes.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function FullBackupButton({ choose = false }: { choose?: boolean }) {
  const [choice, setChoice] = useState(gameSelection);
  const [includeStored, setIncludeStored] = useState(false);
  const kind = choose ? selectedKind(choice) : "full";
  const full = kind === "full";
  const [state, setState] = useState<BackupState>({ phase: "preparing" });
  const request = useRef<XMLHttpRequest | null>(null);
  const file = useRef<string | null>(null);

  function cleanup() {
    request.current?.abort();
    request.current = null;
    if (file.current) release(file.current);
    file.current = null;
  }
  useEffect(() => cleanup, []);

  function start() {
    if (request.current || !kind) return;
    setState({ phase: "preparing" });
    // The browser owns the ZIP blob, so we don't accumulate chunks in JS memory.
    const xhr = new XMLHttpRequest();
    request.current = xhr;
    xhr.open(
      "GET",
      full
        ? "/api/admin/backup" + (includeStored ? "?includeStored=true" : "")
        : "/api/admin/packs?kind=" + kind,
    );
    xhr.responseType = "blob";
    xhr.onprogress = (event) => {
      if (xhr.status === 200 && event.loaded)
        setState({
          phase: "downloading",
          loaded: event.loaded,
          total: event.lengthComputable ? event.total : 0,
        });
    };
    function fail(message: string) {
      if (request.current !== xhr) return;
      request.current = null;
      setState({ phase: "error", message });
    }
    xhr.onerror = () => fail("The connection was interrupted. Check your connection and try again.");
    xhr.onload = async () => {
      const blob: Blob = xhr.response;
      if (xhr.status !== 200 || !blob?.size || blob.type !== "application/zip") {
        let message = "The server could not provide a ZIP. Please try again.";
        if (blob?.type.startsWith("application/json")) {
          try {
            const result = JSON.parse(await blob.text());
            if (typeof result.error === "string") message = result.error;
          } catch {
            /* Keep the fallback for incomplete responses. */
          }
        }
        fail(message);
        return;
      }
      const disposition = xhr.getResponseHeader("Content-Disposition");
      const filename = disposition?.match(/filename="?([\w.-]+\.zip)"?/i)?.[1] || "ctf-rpg-backup.zip";
      const url = URL.createObjectURL(blob);
      file.current = url;
      request.current = null;
      setState({ phase: "ready", url, filename, size: blob.size });
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    };
    xhr.send();
  }

  const busy = state.phase === "preparing" || state.phase === "downloading";
  const percent =
    state.phase === "ready"
      ? 100
      : state.phase === "downloading" && state.total
        ? Math.min(99, Math.floor((100 * state.loaded) / state.total))
        : null;
  const title = {
    choose: "Export",
    preparing: full ? "Preparing full backup…" : "Preparing export…",
    downloading: full ? "Downloading full backup…" : "Downloading export…",
    ready: full ? "Backup ready" : "Export ready",
    error: full ? "Backup download failed" : "Export failed",
  }[state.phase];
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) return cleanup();
        if (!choose) return start();
        setChoice(gameSelection);
        setIncludeStored(false);
        setState({ phase: "choose" });
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className={choose ? "primary" : "secondary-button"}>
          <Download size={17} />
          {choose ? "Export" : "Full backup"}
        </button>
      </DialogTrigger>
      <DialogContent
        className="backup-dialog"
        showCloseButton={state.phase === "choose"}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        {state.phase === "choose" ? (
          <>
            <DialogHeader>
              <DialogTitle>Export</DialogTitle>
              <DialogDescription>
                Check Accounts & progress for a full backup. External links still need their original hosts.
              </DialogDescription>
            </DialogHeader>
            <TransferOptions value={choice} onChange={setChoice} />
            {full && (
              <label className="transfer-extra">
                <input
                  type="checkbox"
                  checked={includeStored}
                  onChange={(e) => setIncludeStored(e.target.checked)}
                />
                Include older uploads removed from the game
              </label>
            )}
            <p className="transfer-note" role="status">
              {full
                ? "Full backup includes the application, password hashes and student records. Keep it private."
                : choice.content
                  ? "This ZIP includes answers and hints. Keep it private."
                  : choice.theme
                    ? "Theme ZIP includes the world and media only."
                    : "Select at least one item."}
            </p>
            <DialogFooter>
              <DialogClose asChild>
                <button className="secondary-button">Cancel</button>
              </DialogClose>
              <button className="primary" disabled={!kind} onClick={start}>
                {full ? "Download full backup" : kind === "game" ? "Download game ZIP" : "Download ZIP"}
              </button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle aria-live="polite">{title}</DialogTitle>
              <DialogDescription>
                {state.phase === "preparing" &&
                  (full
                    ? "Creating a ZIP of the game, media, accounts, and progress. Keep this page open."
                    : "Collecting your selected content and files. Keep this page open.")}
                {state.phase === "downloading" && "Keep this page open until the transfer finishes."}
                {state.phase === "ready" &&
                  "Your browser should start saving the ZIP automatically. Keep the ZIP private."}
                {state.phase === "error" && (
                  <span role="alert" className="error">
                    {state.message}
                  </span>
                )}
              </DialogDescription>
            </DialogHeader>
            {state.phase !== "error" && (
              <div className="grid gap-2">
                <Progress
                  className="backup-progress"
                  value={percent}
                  aria-label={full ? "Full backup progress" : "Export progress"}
                />
                <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums">
                  {state.phase === "preparing" && <ElapsedTime />}
                  {state.phase === "downloading" && (
                    <span>
                      {size(state.loaded)}
                      {state.total ? " of " + size(state.total) : " received"}
                    </span>
                  )}
                  {state.phase === "ready" && (
                    <span>
                      {state.filename} · {size(state.size)}
                    </span>
                  )}
                  {percent !== null && <strong>{percent}%</strong>}
                </div>
              </div>
            )}
            <DialogFooter>
              {state.phase === "ready" && (
                <a className="secondary-button" href={state.url} download={state.filename}>
                  Save ZIP again
                </a>
              )}
              <DialogClose asChild>
                <button type="button" className={state.phase === "ready" ? "primary" : "secondary-button"}>
                  {busy ? "Cancel download" : state.phase === "ready" ? "Done" : "Close"}
                </button>
              </DialogClose>
              {state.phase === "error" && (
                <button type="button" className="primary" onClick={start}>
                  Try again
                </button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
