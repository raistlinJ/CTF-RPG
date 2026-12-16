import { isPlayerEmote, teamEmojiConnections, EMOTE_DURATION_MS } from "./player-emotes.mjs";
import { SPEECH_MS } from "./nearby-chat.mjs";

// The empty name is the local avatar's projection in the 3D renderer.
// Every line involves this viewer. Never draw a speculative spectator route.
export function chatLinks(players, self, deliveries) {
  if (!self) return [];
  const links = [];
  function add(id, peer, outgoing, expiresAt, emoji) {
    const name = peer.username;
    links.push({ key: JSON.stringify([id, name, outgoing]), from: outgoing ? "" : name,
      to: outgoing ? name : "", expiresAt, emoji });
  }
  for (const event of deliveries) {
    for (const { from, to } of teamEmojiConnections(event, players, self))
      add(event.id, event.outgoing ? to : from, event.outgoing, event.expiresAt, event.emoji);
  }
  function speech(peer, outgoing, message) {
    const emoji = isPlayerEmote(message.text) ? message.text : undefined;
    add("say-" + message.id, peer, outgoing, message.expiresAt - SPEECH_MS + EMOTE_DURATION_MS, emoji);
  }
  for (const player of players) {
    if (player.speech) speech(player, false, player.speech);
    if (self.speech?.targets?.includes(player.username)) speech(player, true, self.speech);
    if (isPlayerEmote(player.emote?.emoji))
      add("react-" + player.emote.expiresAt, player, false, player.emote.expiresAt, player.emote.emoji);
    if (isPlayerEmote(self.emote?.emoji))
      add("react-" + self.emote.expiresAt, player, true, self.emote.expiresAt, self.emote.emoji);
  }
  const lanes = new Map();
  for (const link of links) {
    const key = link.from || link.to;
    link.lane = lanes.get(key) ?? 0;
    lanes.set(key, link.lane + 1);
  }
  return links;
}

export function projectedChatPath(from, to, width, height, lane) {
  if (!from || !to) return "";
  const x1 = Math.round(from.x * width), y1 = Math.round(from.chestY * height);
  const x2 = Math.round(to.x * width), y2 = Math.round(to.chestY * height);
  const length = Math.hypot(x2 - x1, y2 - y1);
  const bend = Math.min(95, 20 + length * 0.12) + lane * 36;
  if (length < 18) {
    const loop = 55 + lane * 20;
    return `M${x1} ${y1} C${x1 - loop} ${y1 - loop} ${x2 + loop} ${y2 - loop} ${x2} ${y2}`;
  }
  const cx = (x1 + x2) / 2 + (Math.abs(x2 - x1) < 55 ? bend : 0);
  return `M${x1} ${y1} Q${Math.round(cx)} ${Math.round((y1 + y2) / 2 - bend)} ${x2} ${y2}`;
}
