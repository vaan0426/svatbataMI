// @vitest-environment node
import { describe, expect, it } from "vitest";

import { placeBubble } from "./bubble";

const BOUNDS = { left: 0, top: -200, right: 900, bottom: 600 };
const SIZE = { width: 320, height: 300 };
const PIN = { mark: 52, gap: 12 };

const inside = (spot: { left: number; top: number }, size = SIZE) =>
  spot.left >= BOUNDS.left &&
  spot.left + size.width <= BOUNDS.right &&
  spot.top >= BOUNDS.top &&
  spot.top + size.height <= BOUNDS.bottom;

describe("мястото на балончето", () => {
  it("по начало е над значката, с опашка към нея", () => {
    expect(placeBubble({ x: 450, y: 400 }, SIZE, BOUNDS, PIN)).toEqual({ left: 290, top: 36, side: "above", tail: 160 });
  });

  it("близо до горния ръб се обръща под значката", () => {
    const spot = placeBubble({ x: 450, y: 40 }, SIZE, BOUNDS, PIN);
    expect(spot).toMatchObject({ side: "below", top: 52 });
    expect(inside(spot)).toBe(true);
  });

  it("отстрани се измества, а опашката пак сочи значката", () => {
    const left = placeBubble({ x: 20, y: 400 }, SIZE, BOUNDS, PIN);
    expect(left.left).toBe(0);
    expect(left.tail).toBe(28);
    const right = placeBubble({ x: 860, y: 400 }, SIZE, BOUNDS, PIN);
    expect(right.left).toBe(580);
    expect(right.tail).toBe(280);
    expect(inside(left) && inside(right)).toBe(true);
  });

  it("когато не се побира нито горе, нито долу, пак не излиза от картата", () => {
    const tall = { width: 320, height: 700 };
    const spot = placeBubble({ x: 450, y: 300 }, tall, BOUNDS, PIN);
    expect(spot.side).toBe("over");
    expect(inside(spot, tall)).toBe(true);
  });
});
