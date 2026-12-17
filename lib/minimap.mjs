// Map tiles are addressed by their centers. The SVG uses the same north-up
// axes as the 2D map. Merge runs of floor to keep even a 4× room inexpensive.
export function minimapRoom(engine, map) {
  const { bounds, spawn } = engine.mapInfo(map);
  const { left, top, right, bottom } = bounds;
  let floor = "";
  for (let y = top; y <= bottom; y++) {
    let start = left;
    for (let x = left; x <= right + 1; x++) {
      if (x <= right && !engine.terrainBlocked(map, x, y)) continue;
      if (start < x) floor += `M${start - 0.5} ${y - 0.5}h${x - start}v1H${start - 0.5}Z`;
      start = x + 1;
    }
  }
  // Use only public navigation geometry. Neither hidden entities nor gated
  // challenges should leave a telltale gap in the floor.
  const doors = [...engine.portals, ...(engine.world.transports || [])]
    .filter(link => link.map === map)
    .map(link => ({ id: link.id, x: link.location.x, y: link.location.y, locked: !!link.lock }));
  const width = right - left + 1, height = bottom - top + 1;
  return { left, top, width, height, floor, spawn, doors, canZoom: width > 26 || height > 18 };
}

// Keep markers a constant screen size in both overview and follow modes.
export function minimapView(room, zoom) {
  const follow = zoom && room.canZoom;
  const scale = follow ? 7.5 : Math.min(176 / room.width, 116 / room.height);
  return { ...room, scale, follow };
}

export function minimapPose(view, x, y, yaw) {
  const { scale } = view;
  const offset = (start, size, extent, position) => {
    const startEdge = (start - 0.5) * scale;
    const span = size * scale;
    const dx = !view.follow || span <= extent - 24
      ? (extent - span) / 2
      : Math.min(12, Math.max(extent - 12 - span, extent / 2 - position * scale + startEdge));
    return dx - startEdge;
  };
  const tx = offset(view.left, view.width, 200, x);
  const ty = offset(view.top, view.height, 140, y);
  return { tx, ty, x: x * scale + tx, y: y * scale + ty, angle: -yaw * 180 / Math.PI };
}
