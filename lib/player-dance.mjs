import { CHEER_EMOTE, DANCE_EMOTE, DISCO_EMOTE, EMOTE_DURATION_MS, SAD_DURATION_MS, SAD_EMOTE } from "./player-emotes.mjs";

const turn = 2 * Math.PI;
function ease(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

// Ten beats at 120 bpm. Sample the same phase even if a remote player first
// sees the dancer partway through a spin. Keep the world anchor on the floor.
export function dancePose(remainingMs, reduced = false, routine = DANCE_EMOTE) {
  if (!(remainingMs > 0)) return null;
  if (routine === SAD_EMOTE) {
    // Drop the shoulders, shake the head once, then straighten up.
    const elapsed = Math.max(0, SAD_DURATION_MS - remainingMs);
    const blend = ease(elapsed / 310) * ease(remainingMs / 440);
    const slump = blend * (reduced ? 0.22 : 1);
    const shake = reduced ? 0 : Math.sin(turn * (elapsed - 230) / 680) * slump;
    return {
      routine, blend, slump, shake, x: 0, y: 0, turn: 0, lean: 0,
    };
  }
  const elapsed = Math.max(0, EMOTE_DURATION_MS - remainingMs);
  const blend = ease(Math.min(elapsed, remainingMs) / 240);
  const phase = turn * elapsed / 1000;
  const sway = Math.sin(phase) * blend;
  const bounce = Math.sin(phase) ** 2 * blend;
  if (routine === CHEER_EMOTE) {
    // Jump on the beat, punching both arms overhead on the way up.
    const jump = Math.max(0, 1 - ((elapsed % 500 - 250) / 195) ** 2) * blend;
    return {
      routine, blend, sway, bounce, jump,
      x: 0, y: jump * (reduced ? 0.015 : 0.21),
      turn: sway * (reduced ? 0.05 : 0.2), lean: 0,
    };
  }
  if (routine === DISCO_EMOTE) {
    // Shift weight across two beats and reach diagonally with one arm.
    return {
      routine, blend, sway, bounce,
      x: sway * (reduced ? 0.02 : 0.16),
      y: bounce * (reduced ? 0.005 : 0.035),
      turn: -sway * (reduced ? 0.08 : 0.75),
      lean: sway * (reduced ? 0.03 : 0.22),
    };
  }
  const spin = reduced ? 0 : turn * ease((elapsed - 2000) / 1000);
  return {
    routine, blend, sway, bounce,
    x: sway * (reduced ? 0.02 : 0.115),
    y: bounce * (reduced ? 0.015 : 0.105),
    turn: spin + sway * (reduced ? 0.08 : 0.55),
    lean: -sway * (reduced ? 0.03 : 0.12),
  };
}

// Both avatar kits use left leg, left arm, right leg, right arm, pivoted at
// the hips and shoulders. The raised arm alternates with the stepping foot.
export function danceLimbs(limbs, pose) {
  const { blend, sway, bounce } = pose;
  for (let i = 0; i < 4; i += 2) {
    const side = i === 0 ? -1 : 1;
    if (pose.routine === SAD_EMOTE) {
      limbs[i].rotation.x = limbs[i].rotation.z = 0;
      limbs[i + 1].rotation.x = -0.42 * pose.slump;
      limbs[i + 1].rotation.z = side * 0.08 * pose.slump;
      continue;
    }
    const lift = Math.max(0, side * sway);
    if (pose.routine === CHEER_EMOTE) {
      limbs[i].rotation.x = 0.38 * pose.jump;
      limbs[i].rotation.z = side * 0.56 * pose.jump;
      limbs[i + 1].rotation.x = -0.32 * blend;
      limbs[i + 1].rotation.z = side * (1.1 * blend + 1.6 * bounce);
      continue;
    }
    if (pose.routine === DISCO_EMOTE) {
      limbs[i].rotation.x = -0.35 * lift;
      limbs[i].rotation.z = side * (0.12 * blend + 0.38 * lift);
      limbs[i + 1].rotation.x = -0.55 * blend;
      limbs[i + 1].rotation.z = side * (0.48 * blend + 2.04 * lift);
      continue;
    }
    limbs[i].rotation.x = -0.8 * lift;
    limbs[i].rotation.z = side * (0.1 * blend + 0.22 * lift);
    limbs[i + 1].rotation.x = -0.48 * blend - 0.28 * bounce;
    limbs[i + 1].rotation.z = side * (1.58 * blend - 0.93 * side * sway);
  }
}
