import { useRef, useState } from "react";
import { Upload } from "lucide-react";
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
import {
  THEME_PACK_LIMIT,
  CONTENT_PACK_LIMIT,
  GAME_PACK_LIMIT,
  FULL_BACKUP_LIMIT,
} from "@/lib/pack-limits.mjs";
import TransferOptions, { gameSelection, selectedKind, type Selection } from "./transfer-options";

const limits = {
  backup: FULL_BACKUP_LIMIT,
  game: GAME_PACK_LIMIT,
  theme: THEME_PACK_LIMIT,
  content: CONTENT_PACK_LIMIT,
};
type Kind = keyof typeof limits;
type Files = Partial<Record<Kind, File>>;
export type ImportPlan = {
  kind: Kind;
  file: File;
  paired?: File;
  selection: NonNullable<ReturnType<typeof selectedKind>>;
};

async function identify(files: File[]) {
  if (files.length > 2) throw Error("Choose one ZIP or a matching pair of world and challenge ZIPs.");
  const { unzipSync } = await import("fflate");
  const found: Files = {};
  for (const file of files) {
    if (file.size > FULL_BACKUP_LIMIT) throw Error("Choose a ZIP of 640 MB or less.");
    // Only read the directory here. The server validates the manifest and files.
    const names = new Set<string>();
    try {
      unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter(entry) {
          names.add(entry.name);
          return false;
        },
      });
    } catch {
      throw Error("Could not read this ZIP. Check that the download finished.");
    }
    const kind = names.has("backup.json")
      ? "backup"
      : names.has("game.json")
        ? "game"
        : names.has("theme.yaml")
          ? "theme"
          : names.has("content.yaml")
            ? "content"
            : null;
    if (!kind) throw Error("Choose a full backup, game, theme or challenge ZIP.");
    if (file.size > limits[kind])
      throw Error(`The ${kind} ZIP must be at most ${limits[kind] / 1048576} MB.`);
    found[kind] = file;
  }
  if (files.length === 2 && !(found.theme && found.content))
    throw Error("Only a theme ZIP and a challenge ZIP can be imported together.");
  return found;
}

export default function ImportButton({
  canRestore,
  review,
}: {
  canRestore: boolean;
  review: (plan: ImportPlan) => void;
}) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<Files>({});
  const [choice, setChoice] = useState<Selection>(gameSelection);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const combined = files.game || files.backup;
  const available = {
    theme: !!(combined || files.theme),
    content: !!(combined || files.content),
    full: !!files.backup,
  };
  const selection = selectedKind(choice);
  async function choose(selected: File[]) {
    const version = ++sequence.current;
    setFiles({});
    setError("");
    setReading(!!selected.length);
    if (!selected.length) return;
    try {
      const next = await identify(selected);
      if (version !== sequence.current) return;
      setFiles(next);
      setChoice({
        theme: !next.content || !!next.theme,
        content: !next.theme || !!next.content,
        full: false,
      });
    } catch (e) {
      if (version === sequence.current) setError((e as Error).message);
    } finally {
      if (version === sequence.current) setReading(false);
    }
  }
  function proceed() {
    const file = combined || (choice.theme ? files.theme : files.content);
    if (!file || !selection) return;
    review({
      kind: files.backup ? "backup" : files.game ? "game" : choice.theme ? "theme" : "content",
      file,
      selection,
      paired: choice.theme && choice.content ? files.content : undefined,
    });
    setOpen(false);
    void choose([]);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) void choose([]);
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className="secondary-button">
          <Upload size={17} />
          Import
        </button>
      </DialogTrigger>
      <DialogContent className="backup-dialog">
        <DialogHeader>
          <DialogTitle>Import</DialogTitle>
          <DialogDescription>
            Select a backup, game, theme or challenge ZIP to see what you can import. You can select matching
            theme and challenge ZIPs together.
          </DialogDescription>
        </DialogHeader>
        <label className="transfer-file">
          ZIP files
          <input
            type="file"
            multiple
            accept=".zip,application/zip"
            onChange={(e) => void choose(Array.from(e.target.files || []))}
          />
        </label>
        {reading && <p role="status">Reading ZIP…</p>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {(available.theme || available.content) && (
          <>
            <strong>
              {files.backup
                ? "Full backup"
                : files.game
                  ? "Game ZIP"
                  : files.theme && files.content
                    ? "Matching packs"
                    : files.theme
                      ? "Theme ZIP"
                      : "Challenge ZIP"}
            </strong>
            <TransferOptions
              value={choice}
              onChange={setChoice}
              available={available}
              canRestore={canRestore}
            />
            <p className="transfer-note" role="status">
              {choice.full
                ? "Full restore replaces all game records and signs everyone out. Archived uploads in the backup are included."
                : files.backup && canRestore
                  ? "Check Accounts & progress for a full restore. Leave it unchecked to keep current records."
                  : "Only selected content will be replaced. Current accounts and progress stay saved."}
            </p>
          </>
        )}
        {!combined && !files.theme && !files.content && (
          <a className="text-sm underline" href="/admin/data/ctfd">
            Import a CTFd export
          </a>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <button className="secondary-button">Cancel</button>
          </DialogClose>
          <button
            className="primary"
            disabled={reading || !selection || !(available.theme || available.content)}
            onClick={proceed}
          >
            Review import
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
