// Match world.step: the purple spawn gate goes back along the actual journey,
// even when several transports lead into the same room.
export function roomPortals(engine, map, travel) {
  const routes = [...engine.portals, ...engine.world.transports].filter(t => t.map === map);
  const last = travel?.at(-1);
  if (last?.to === map)
    routes.push({ id: "return", location: engine.mapInfo(map).spawn, to: last.from, returning: true });
  return routes;
}
