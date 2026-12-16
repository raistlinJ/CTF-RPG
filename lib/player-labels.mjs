// Use screen pixels so labels stay legible at any zoom. Stack overlapping
// names above one another, giving incoming speech first choice of space.
export function placePlayerLabels(labels, width) {
  const placed = [];
  const priority = label => label.speaking ? (label.username ? 2 : 1) : 0;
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
    const item = { username: label.username, left, right, top, bottom: top + label.height };
    // Maintain bottom-to-top order so moving a name up cannot create a new overlap.
    const index = placed.findIndex(p => p.top < top);
    placed.splice(index === -1 ? placed.length : index, 0, item);
  }
  return placed;
}
