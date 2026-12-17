"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { advanceWalk, walkInput } from "@/lib/free-movement.mjs";
import { isMovementKey } from "@/lib/player-movement.mjs";

type Point = { x: number; y: number };
type Tile = { map: string; pos: Point };
type Solid = (x: number, y: number) => boolean;

function suspended() {
  return document.hidden || document.activeElement?.closest("input,textarea,select,[contenteditable=true]") ||
    document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]');
}

// Only publish tile changes to React. The camera and avatar sample the precise
// position directly on the renderer's frame clock.
export function useFreeMovement<P extends Tile>(
  active: boolean,
  enabled: boolean,
  place: P,
  cross: (from: P, dx: number, dy: number) => P,
  onTile: (next: P) => void,
  onPosition: (tile: Point, x: number, y: number) => void,
) {
  const [input] = useState(walkInput);
  const state = useRef({ point: place.pos, place, moving: false });
  useLayoutEffect(() => {
    const motion = state.current;
    if (!active || motion.place !== place) {
      motion.point = place.pos;
      motion.place = place;
      motion.moving = false;
      input.clear();
    }
  }, [active, place, input]);
  useEffect(() => {
    if (!active || !enabled) return;
    function down(e: KeyboardEvent) {
      const key = e.key.toLowerCase();
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || suspended()) return;
      if (key !== "shift" && !isMovementKey(key)) return;
      if (key !== "shift") e.preventDefault();
      if (!e.repeat) input.press(key);
    }
    function up(e: KeyboardEvent) { input.release(e.key.toLowerCase()); }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", input.clear);
    document.addEventListener("visibilitychange", input.clear);
    return () => {
      input.clear();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", input.clear);
      document.removeEventListener("visibilitychange", input.clear);
    };
  }, [input, active, enabled]);

  function frame(dt: number, turn: number, solid: Solid) {
    const motion = state.current;
    const direction = input.read(turn);
    const previous = motion.point;
    const previousMap = motion.place.map;
    const steering = !!(direction.dx || direction.dy);
    if (steering) {
      if (!enabled || suspended()) input.clear();
      else {
        const next = advanceWalk(previous, motion.place, direction, dt, solid, cross);
        if (next.stop) input.clear();
        if (motion.place !== next.place) onTile(next.place);
        motion.place = next.place;
        motion.point = next.point;
      }
    }
    const { x, y } = motion.point;
    const moving = x !== previous.x || y !== previous.y;
    if (moving || motion.moving) onPosition(motion.place.pos, x, y);
    motion.moving = moving;
    return { x, z: y, moving: moving && motion.place.map === previousMap, steering };
  }
  return { frame, input };
}
