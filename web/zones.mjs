// EVO's default touch zones, in 0 to 1 coordinates from the top left of the canvas. The glass
// creature uses them as its zoneAt, and EVO uses them for a creature that has no zoneAt.
export function screenZoneAt(x, y) {
  const nx = x - 0.5;
  const ny = y - 0.5;
  if (Math.abs(nx) < 0.13 && Math.abs(ny) < 0.15) return "core";
  if (ny <= -0.13 && Math.abs(nx) < 0.34) return "crown";
  if (Math.abs(nx) >= 0.13 && Math.abs(nx) < 0.41 && Math.abs(ny) < 0.24) return nx < 0 ? "left" : "right";
  return null;
}
