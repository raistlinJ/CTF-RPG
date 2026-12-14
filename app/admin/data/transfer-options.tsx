export type Selection = { theme: boolean; content: boolean; full: boolean };
export const gameSelection = { theme: true, content: true, full: false };

export function selectedKind(value: Selection) {
  if (value.full) return "full";
  if (value.theme && value.content) return "game";
  return value.theme ? "theme" : value.content ? "content" : null;
}

export default function TransferOptions({
  value,
  onChange,
  available = { ...gameSelection, full: true },
  canRestore = true,
}: {
  value: Selection;
  onChange: (next: Selection) => void;
  available?: Selection;
  canRestore?: boolean;
}) {
  return (
    <div className="transfer-options">
      {available.theme && (
        <label>
          <input
            type="checkbox"
            disabled={value.full}
            checked={value.theme}
            onChange={(e) => onChange({ ...value, theme: e.target.checked })}
          />
          <span>
            World &amp; media
            <small>Maps, characters, artwork, music and sounds, including unused library uploads.</small>
          </span>
        </label>
      )}
      {available.content && (
        <label>
          <input
            type="checkbox"
            disabled={value.full}
            checked={value.content}
            onChange={(e) => onChange({ ...value, content: e.target.checked })}
          />
          <span>
            Challenges &amp; files
            <small>Questions, answers, hints, placements, videos and local attachments.</small>
          </span>
        </label>
      )}
      {available.full && (
        <label>
          <input
            type="checkbox"
            disabled={!canRestore}
            checked={value.full}
            onChange={(e) => onChange({ ...gameSelection, full: e.target.checked })}
          />
          <span>
            Accounts &amp; progress
            <small>
              {canRestore
                ? "Includes teams, messages, scores and settings. Requires the world and challenges."
                : "Sign in as the protected administrator to restore private records."}
            </small>
          </span>
        </label>
      )}
    </div>
  );
}
