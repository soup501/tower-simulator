// Entry point for typed transmissions: strict rules first, then the game's own checks.
// Unclear transmissions are logged and change nothing.
import type { World } from "../sim/world";
import { logRadio } from "../sim/world";
import { handleTyped, type CommandResult } from "./commands";
import { parseStandard } from "./rules";

type Channel = "ground" | "tower" | "approach";
const POSITION: Record<Channel, string> = { ground: "Ground", tower: "Tower", approach: "Approach" };
export const UNCLEAR = "Not understood. Use standard phrasing, for example 'United 1234, pushback approved, expect runway 14'.";

export function interpret(w: World, channel: Channel, raw: string, selectedId?: string): CommandResult {
  const parsed = parseStandard(raw);
  if (parsed.status === "ok") return handleTyped(w, channel, raw, selectedId, parsed.command);
  let world = logRadio(w, { channel, from: POSITION[channel], text: raw.trim() });
  if (parsed.status === "advisory") {
    return { world, ok: false, message: "Advisory only. Nothing was issued." };
  }
  world = logRadio(world, { channel, from: "System", text: UNCLEAR });
  return { world, ok: false, message: UNCLEAR };
}
