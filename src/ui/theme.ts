// Palette from design-concepts.html (light).
export const C = {
  ink: "#182c32", sub: "#4b646d", panel: "#fffef8", water: "#d6ecea", land: "#e6eee0", field: "#d7e5cf",
  roads: "#f3f8ed", apron: "#c2d2c3", runway: "#3c5158", marks: "#eaf1e7", teal: "#155c53",
  warning: "#8c4e19", city: "#58766e", ridge: "#608998", taxi: "#aab9ab",
};
// Fixed palette, assigned in order to aircraft as they first appear. The first four are the original aircraft's colours.
export const AIRCRAFT_PALETTE = [
  "#135895", "#963e59", "#5b4b9c", "#825002", "#1f7a5a", "#b5562b", "#2e7d9a", "#7a3e9d",
];
const FIXED_COLOR: Record<string, string> = {
  UAL1234: AIRCRAFT_PALETTE[0], AAL2448: AIRCRAFT_PALETTE[1], N123AB: AIRCRAFT_PALETTE[2], N218VT: AIRCRAFT_PALETTE[3],
  AAL1522: AIRCRAFT_PALETTE[4], UAL678: AIRCRAFT_PALETTE[5],
};
const colorById = new Map<string, string>(Object.entries(FIXED_COLOR));

// The colour for an aircraft id. An id seen for the first time takes the next palette colour in order.
export function aircraftColor(id: string): string {
  let c = colorById.get(id);
  if (c === undefined) {
    c = AIRCRAFT_PALETTE[colorById.size % AIRCRAFT_PALETTE.length];
    colorById.set(id, c);
  }
  return c;
}

// Lookup by id that never fails: any id has a colour (existing callers index this like a record).
export const FLIGHT_COLOR: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_t, key) => (typeof key === "string" ? aircraftColor(key) : undefined),
});

// "#rrggbb" -> rgba() with the given opacity, for translucent log rows.
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
