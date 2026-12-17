// Use screen pixels so labels stay legible at any zoom. Stack overlapping
// names above one another, giving incoming speech first choice of space.
export function placePlayerLabels(labels, width, controls = []) {
  const placed = [];
  const priority = label => label.speaking ? (label.username ? 2 : 1) : label.username.startsWith("portal:") ? -1 : 0;
  const sorted = [...labels].sort((a, b) =>
    priority(b) - priority(a) || a.distance - b.distance || a.username.localeCompare(b.username));
  for (const label of sorted) {
    let left = Math.max(5, Math.min(width - label.width - 5, label.x - label.width / 2));
    let right = left + label.width;
    const above = label.y - label.height - 10;
    const base = label.speaking ? Math.max(5, above) : above;
    let top = base;
    for (const other of placed) {
      if (right + 5 <= other.left || left >= other.right + 5) continue;
      if (top >= other.bottom + 6 || top + label.height + 6 <= other.top) continue;
      // Slightly offset adjacent names before stacking them into the top HUD.
      const beside = left < other.left ? other.left - 5 - label.width : other.right + 5;
      if (Math.abs(beside - left) < label.width * (label.speaking ? 0.7 : 1 / 3) && beside >= 5 && beside + label.width <= width - 5 &&
          placed.every(p => beside >= p.right + 5 || beside + label.width + 5 <= p.left ||
            top >= p.bottom + 6 || top + label.height + 6 <= p.top)) {
        left = beside;
        right = left + label.width;
        break;
      }
      top = other.top - label.height - 6;
    }
    if (top < 4 || base - top > (label.height + 6) * 3) continue;
    if (label.username.startsWith("portal:")) {
      // Keep a destination close to its arch. If the arch itself is behind
      // the HUD, let its label come back when the player looks toward it.
      const blocked = controls.filter(p => top < p.bottom + 5 && top + label.height > p.top - 5);
      const overlap = p => right + 5 > p.left && left < p.right + 5;
      if (blocked.some(overlap)) {
        const edge = blocked.find(overlap);
        left = label.x < edge.left ? edge.left - label.width - 5 : edge.right + 5;
        right = left + label.width;
        if (left < 5 || right > width - 5 || label.x < left || label.x > right ||
            blocked.some(overlap) || placed.some(p => overlap(p) && top < p.bottom + 6 && top + label.height > p.top - 6)) continue;
      }
    }
    const item = { username: label.username, left, right, top, bottom: top + label.height };
    // Maintain bottom-to-top order so moving a name up cannot create a new overlap.
    const index = placed.findIndex(p => p.top < top);
    placed.splice(index === -1 ? placed.length : index, 0, item);
  }
  return placed;
}
