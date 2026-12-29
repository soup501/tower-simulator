import { describe, it, expect } from "vitest";
import { overlaps, nudgeClear, freeSpot, textBox, placeTag, type Box } from "./draw";

describe("map label placement", () => {
  it("moves an aircraft tag clear of the box it overlaps", () => {
    const taken: Box[] = [{ x: 0, y: 0, w: 60, h: 16 }];
    const tag: Box = { x: 10, y: 4, w: 40, h: 16 };
    expect(overlaps(taken[0], tag)).toBe(true);
    const placed = nudgeClear(tag, taken);
    expect(taken.some((t) => overlaps(t, placed))).toBe(false);
    expect(placed.x).toBe(tag.x);
  });

  it("leaves a tag in place when nothing is in the way", () => {
    const placed = nudgeClear({ x: 0, y: 0, w: 10, h: 10 }, [{ x: 100, y: 100, w: 10, h: 10 }]);
    expect(placed).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });

  it("keeps two tags apart after placement", () => {
    const first: Box = { x: 0, y: 0, w: 50, h: 16 };
    const taken = [first];
    const second = nudgeClear({ x: 5, y: 2, w: 50, h: 16 }, taken);
    expect(overlaps(first, second)).toBe(false);
  });

  it("picks the first free candidate for a label", () => {
    const taken: Box[] = [{ x: 0, y: 0, w: 30, h: 10 }];
    const a: Box = { x: 5, y: 2, w: 10, h: 10 };
    const b: Box = { x: 50, y: 50, w: 10, h: 10 };
    expect(freeSpot([a, b], taken)).toBe(b);
    expect(freeSpot([a], taken)).toBe(a);
  });

  it("centres a text box on its point and offsets it", () => {
    const box = textBox("GATE", 10, { x: 100, y: 100 }, 5, -5);
    expect(box.x + box.w / 2).toBeCloseTo(105);
    expect(box.y + box.h / 2).toBeCloseTo(95);
  });

  it("moves a tag clear of the Class D SFC label box", () => {
    const classD = textBox("CLASS D SFC–2,600 MSL", 9, { x: 200, y: 200 });
    const x = classD.x + classD.w / 2 - 15;
    const y = classD.y + classD.h / 2 + 2;
    const placed = placeTag(x, y, 800, 60, 30, [classD]);
    expect(overlaps(classD, placed)).toBe(false);
  });
});
