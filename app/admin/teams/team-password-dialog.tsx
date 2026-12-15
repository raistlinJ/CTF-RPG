"use client";
import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Props = {
  team: { id: string; name: string; revision: number };
  onClose: () => void;
  onSaved: (revision: number) => void;
};

export default function TeamPasswordDialog({ team, onClose, onSaved }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password");
    if (typeof password !== "string" || !password.trim()) {
      setError("Enter a password that contains more than spaces.");
      return;
    }
    if (password !== fields.get("confirm")) {
      setError("The passwords don’t match. Enter the same password twice.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-password", id: team.id, revision: team.revision, password }),
      });
      const result = await response.json() as { revision: number; error?: string };
      if (!response.ok) throw Error(result.error || "Could not update the team password.");
      onSaved(result.revision);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving.current) onClose(); }}>
      <DialogContent className="team-action-modal" showCloseButton={false}>
        <DialogTitle>Set password for {team.name}</DialogTitle>
        <DialogDescription>
          New members will need this password to join. Current members stay on the team.
        </DialogDescription>
        <form className="admin-editor team-action-form" method="post" onSubmit={save}>
          <fieldset disabled={busy}>
            <label>
              New team password
              <input type="password" name="password" required minLength={8} maxLength={128}
                autoComplete="new-password" aria-describedby="team-password-help" />
            </label>
            <small id="team-password-help">Use 8–128 characters.</small>
            <label>
              Confirm team password
              <input type="password" name="confirm" required minLength={8} maxLength={128}
                autoComplete="new-password" />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="team-card-actions">
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button type="submit" className="primary">{busy ? "Saving…" : "Save password"}</button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
