// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
export const EMOTE_DURATION_MS = 5000;
// Avatar actions stay separate from messages and NPC puzzle answers.
export const DANCE_EMOTE = "🕺";
export const CHEER_EMOTE = "🙌";
export const DISCO_EMOTE = "💃";
export const SAD_EMOTE = "😔";
export const SAD_DURATION_MS = 1400;
export function emoteDuration(emoji) {
  return emoji === SAD_EMOTE ? SAD_DURATION_MS : EMOTE_DURATION_MS;
}
export function isAvatarAction(emoji) {
  return emoji === SAD_EMOTE || isDanceEmote(emoji);
}
export function isDanceEmote(emoji) {
  return emoji === DANCE_EMOTE || emoji === CHEER_EMOTE || emoji === DISCO_EMOTE;
}
export function victoryDance({ personalSolve, map, x, y }, username) {
  if (personalSolve) return DANCE_EMOTE;
  // Vary the supporting routine by player and solve. Send the choice to peers.
  let hash = x + y;
  for (const ch of username + map) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return hash & 1 ? CHEER_EMOTE : DISCO_EMOTE;
}
export function isPresenceEmote(emoji) {
  return isAvatarAction(emoji) || isPlayerEmote(emoji);
}
export const PLAYER_EMOTES = [
  { emoji: "👋", label: "Wave" },
  { emoji: "👍", label: "Thumbs up" },
  { emoji: "👎", label: "Thumbs down" },
  { emoji: "😮", label: "Wow face" },
  { emoji: "😢", label: "Cry face" },
];
export function isPlayerEmote(emoji) {
  return PLAYER_EMOTES.some(emote => emote.emoji === emoji);
}

// Repeated snapshots of one action should not restart its timer or animation.
export function presenceEmote(previous, action, now) {
  if (!action || !isPresenceEmote(action.emoji) || !(action.remainingMs > 0)) return undefined;
  const expiresAt = now + Math.min(action.remainingMs, emoteDuration(action.emoji));
  if (previous?.emoji === action.emoji && Math.abs(previous.expiresAt - expiresAt) <= 150)
    return previous;
  return { emoji: action.emoji, expiresAt };
}

function teamName(label) {
  return /^team\b/i.test(label) ? label : `Team ${label}`;
}

export function teamEmojiNotice(event, outgoingSubject = "You") {
  if (event.toUser) return event.outgoing
    ? `${outgoingSubject} sent ${event.toUser} a ${event.emoji}`
    : `${event.sender} sent you a ${event.emoji}`;
  return event.outgoing
    ? `${outgoingSubject} sent ${teamName(event.toTeam.label)} a ${event.emoji}`
    : `${event.fromTeam ? teamName(event.fromTeam.label) : "Instructors"} sent you a ${event.emoji}`;
}

export function teamEmojiTargets(event, player) {
  return event.outgoing
    ? event.toUser ? player.username === event.toUser : player.team === event.toTeam.id
    : player.username === event.sender;
}

// Use only visible players on the current map; never invent an off-map endpoint.
export function teamEmojiConnections(event, players, self) {
  if (!self) return [];
  if (event.outgoing) {
    if (event.sender !== self.username) return [];
    return players.filter(player => player.username !== self.username && teamEmojiTargets(event, player))
      .map(player => ({ from: self, to: player }));
  }
  if (event.toUser ? self.username !== event.toUser : self.team !== event.toTeam.id) return [];
  const sender = players.find(player => player.username === event.sender && player.username !== self.username);
  return sender ? [{ from: sender, to: self }] : [];
}

export const EMOJI_DELIVERY_COLORS = ["#73edc8", "#ffc857", "#88b8ff", "#f6a0dd", "#c5adff", "#ff9f79", "#6de1f2", "#d2ed78"];
export function emojiDeliveryColors(keys) {
  const used = new Set();
  return keys.map((key, position) => {
    let hash = 0;
    for (const character of key) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
    if (used.size === EMOJI_DELIVERY_COLORS.length)
      return `hsl(${((position - EMOJI_DELIVERY_COLORS.length) * 137.508 + 17) % 360} 85% 72%)`;
    let index = hash % EMOJI_DELIVERY_COLORS.length;
    for (let step = 0; step < EMOJI_DELIVERY_COLORS.length && used.has(index); step++)
      index = (index + 1) % EMOJI_DELIVERY_COLORS.length;
    used.add(index);
    return EMOJI_DELIVERY_COLORS[index];
  });
}
