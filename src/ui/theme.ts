// Palette from design-concepts.html (light).
export const C = {
  ink: "#182c32", sub: "#4b646d", panel: "#fffef8", water: "#d6ecea", land: "#e6eee0", field: "#d7e5cf",
  roads: "#f3f8ed", apron: "#c2d2c3", runway: "#3c5158", marks: "#eaf1e7", teal: "#155c53",
  warning: "#8c4e19", city: "#58766e", ridge: "#608998", taxi: "#aab9ab",
};
export const FLIGHT_COLOR: Record<string, string> = {
  UAL1234: "#135895", AAL2448: "#963e59", N123AB: "#5b4b9c", N218VT: "#825002",
};

// "#rrggbb" -> rgba() with the given opacity, for translucent log rows.
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
