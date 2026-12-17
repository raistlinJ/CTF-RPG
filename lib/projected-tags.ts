import { placePlayerLabels } from "./player-labels.mjs";

export type Anchors = Map<string, { x: number; y: number; chestY: number; distance: number }>;

export function positionTags(layer: HTMLDivElement | null, anchors: Anchors) {
  if (!layer?.childElementCount) return;
  const width = layer.clientWidth, height = layer.clientHeight;
  const tags = Array.from(layer.querySelectorAll<HTMLElement>(".player-tag"));
  const labels = tags.flatMap(tag => {
    const username = tag.dataset.anchor!;
    const point = anchors.get(username);
    return point ? [{
      username, x: point.x * width, y: point.y * height, distance: point.distance,
      width: tag.offsetWidth, height: tag.offsetHeight, speaking: !!tag.querySelector(".player-speech"),
    }] : [];
  });
  const controls = [];
  if (labels.some(label => label.username.startsWith("portal:"))) {
    const root = layer.closest(".in-world, .stage");
    const bounds = layer.getBoundingClientRect();
    for (const el of root?.querySelectorAll(".play-heading,.player-header,.view-mode,.camera-compass,.room-minimap,.walk-tools > *") ?? []) {
      const rect = el.getBoundingClientRect();
      if (rect.width && rect.height) controls.push({
        left: rect.left - bounds.left, right: rect.right - bounds.left,
        top: rect.top - bounds.top, bottom: rect.bottom - bounds.top,
      });
    }
  }
  const positions = new Map(placePlayerLabels(labels, width, controls).map(p => [p.username, p]));
  for (const tag of tags) {
    const anchor = tag.dataset.anchor!;
    const position = positions.get(anchor);
    tag.style.visibility = position ? "visible" : "hidden";
    if (!position) continue;
    tag.style.transform = `translate3d(${Math.round(position.left)}px, ${Math.round(position.bottom)}px, 0) translateY(-100%)`;
    // A prompt clamped to the screen edge should still point at its object.
    if (anchor.startsWith("interaction:") || anchor.startsWith("portal:")) {
      const offset = anchors.get(anchor)!.x * width - position.left;
      tag.style.setProperty("--pointer-x", Math.round(offset) + "px");
    }
  }
}
