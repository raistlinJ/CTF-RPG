// Room distances include the fractional steps used by the 3D movement layer.
export const CHAT_RADIUS = 5;
export const SPEECH_MS = 8000;
export const SPEECH_LIMIT = 120;
export const TYPING_IDLE_MS = 2500;
export const TYPING_TTL_MS = 3000;

export function inEarshot(a, b) {
  const dx = (a.x - b.x) * 1000 + (a.offsetX ?? 0) - (b.offsetX ?? 0);
  const dy = (a.y - b.y) * 1000 + (a.offsetY ?? 0) - (b.offsetY ?? 0);
  return dx * dx + dy * dy <= (CHAT_RADIUS * 1000) ** 2;
}

export function speechText(value) {
  if (typeof value !== "string" || value.length > SPEECH_LIMIT) return "";
  return value.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069\s]+/gu, " ").trim();
}

// Deadlines are local. Polling the same utterance must never extend its life.
export function receiveSpeech(previous, incoming, now) {
  if (!incoming || !(incoming.remainingMs > 0)) return undefined;
  if (previous?.id === incoming.id) return previous;
  return { id: incoming.id, text: incoming.text, expiresAt: now + Math.min(incoming.remainingMs, SPEECH_MS) };
}

// Only keep bubbles already delivered to this viewer. A sender's timestamp
// identifies the same message across motion polls, full polls and re-entry.
export const NEARBY_HISTORY_LIMIT = 50;

export function addNearbyMessages(history, players, self) {
  const added = [];
  for (const player of [...players, self]) {
    if (!player?.speech) continue;
    const { username, speech: { id, text } } = player;
    const key = `${username}/${id}`;
    if (history.some(entry => entry.key === key)) continue;
    const kind = player === self ? "self" : player.role === "admin" ? "instructor" :
      player.teammate ? "teammate" : "other";
    added.push({ key, username, id, text, kind });
  }
  if (!added.length) return history;
  const next = history.concat(added).sort((a, b) => a.id - b.id || a.username.localeCompare(b.username))
    .slice(-NEARBY_HISTORY_LIMIT);
  // Ignore older bubbles that are still active but already aged out of a busy feed.
  return next.length === history.length && next.every((entry, i) => entry === history[i]) ? history : next;
}
