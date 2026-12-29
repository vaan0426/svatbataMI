// @vitest-environment node
import { describe, expect, it } from "vitest";

import { spreadMarks } from "./spread";

const BOUNDS = { left: 0, top: 0, right: 1000, bottom: 600 };

describe("раздалечаване на значките", () => {
  const same = [1, 2, 3, 4].map((id) => ({ id, x: 500, y: 300 }));

  it("фирми на едно място не се покриват; първата по номер остава на мястото си", () => {
    const spots = spreadMarks(same, 40, BOUNDS);
    expect(spots.get(1)).toEqual({ x: 500, y: 300 });
    // Второто застава отдясно на първото.
    expect(spots.get(2)).toEqual({ x: 540, y: 300 });
    const all = [...spots.values()];
    for (let a = 0; a < all.length; a += 1) {
      for (let b = a + 1; b < all.length; b += 1) {
        expect(Math.hypot(all[a]!.x - all[b]!.x, all[a]!.y - all[b]!.y)).toBeGreaterThanOrEqual(39.9);
      }
      expect(Math.hypot(all[a]!.x - 500, all[a]!.y - 300)).toBeLessThanOrEqual(81);
    }
  });

  it("винаги по един и същи начин, в какъвто и ред да дойдат", () => {
    expect(spreadMarks([...same].reverse(), 40, BOUNDS)).toEqual(spreadMarks(same, 40, BOUNDS));
  });

  it("с ограничени кръгове значка не отива далеч от мястото си — предпочита да остане на него", () => {
    const crowd = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, x: 500, y: 300 }));
    const spots = [...spreadMarks(crowd, 40, BOUNDS, 2).values()];
    expect(spots).toHaveLength(40);
    for (const spot of spots) expect(Math.hypot(spot.x - 500, spot.y - 300)).toBeLessThanOrEqual(80.001);
    expect(new Set(spots.map((spot) => `${spot.x} ${spot.y}`)).size).toBeGreaterThanOrEqual(15);
  });

  it("далечните не мърдат, а до ръба не се излиза навън", () => {
    const far = [{ id: 1, x: 100, y: 100 }, { id: 2, x: 300, y: 100 }];
    expect(spreadMarks(far, 40, BOUNDS).get(2)).toEqual({ x: 300, y: 100 });
    const corner = spreadMarks([{ id: 1, x: 0, y: 0 }, { id: 2, x: 0, y: 0 }], 40, BOUNDS).get(2)!;
    expect(corner.x).toBeGreaterThanOrEqual(0);
    expect(corner.y).toBeGreaterThanOrEqual(0);
    expect(Math.hypot(corner.x, corner.y)).toBeGreaterThanOrEqual(39.9);
  });
});
