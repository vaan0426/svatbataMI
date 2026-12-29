// @vitest-environment node
import { describe, expect, it } from "vitest";

import { BULGARIA, kmBetween, lngLat, MAP_BOUNDS, placeOf, worldPoint } from "./mercator";

describe("местата и пикселите", () => {
  const sofia = { latitude: 42.6977, longitude: 23.3219 };

  it("редът на библиотеката е дължина, после ширина", () => {
    expect(lngLat(sofia)).toEqual([23.3219, 42.6977]);
  });

  it("проекцията на картата: нулата е в средата на света, всяко приближение удвоява", () => {
    expect(worldPoint({ latitude: 0, longitude: 0 }, 0)).toEqual({ x: 256, y: 256 });
    const near = worldPoint(sofia, 11);
    const far = worldPoint(sofia, 10);
    expect(near.x).toBeCloseTo(far.x * 2, 6);
    expect(near.y).toBeCloseTo(far.y * 2, 6);
    // На север y намалява, на изток x расте.
    expect(worldPoint({ ...sofia, latitude: 43 }, 10).y).toBeLessThan(far.y);
    expect(worldPoint({ ...sofia, longitude: 24 }, 10).x).toBeGreaterThan(far.x);
  });

  it("разстоянието е в километри", () => {
    // 0,1 градуса ширина са около 11 км; 0,1 градуса дължина на тази ширина — около 8 км.
    expect(kmBetween(sofia, { ...sofia, latitude: 42.7977 })).toBeCloseTo(11.1, 0);
    expect(kmBetween(sofia, { ...sofia, longitude: 23.4219 })).toBeCloseTo(8.2, 0);
  });

  it("липсващо, половин или чуждо място не се рисува", () => {
    expect(placeOf(null, null)).toBeNull();
    expect(placeOf(42.7, null)).toBeNull();
    expect(placeOf(undefined, 23.3)).toBeNull();
    expect(placeOf(Number.NaN, 23.3)).toBeNull();
    // Разменени ширина и дължина и град извън картата.
    expect(placeOf(23.3, 42.7)).toBeNull();
    expect(placeOf(48.2, 16.4)).toBeNull();
    expect(placeOf(42.7, 23.3)).toEqual({ latitude: 42.7, longitude: 23.3 });
  });

  it("цяла България е вътре в границите на картата", () => {
    expect(BULGARIA[0][0]).toBeGreaterThan(MAP_BOUNDS[0][0]);
    expect(BULGARIA[0][1]).toBeGreaterThan(MAP_BOUNDS[0][1]);
    expect(BULGARIA[1][0]).toBeLessThan(MAP_BOUNDS[1][0]);
    expect(BULGARIA[1][1]).toBeLessThan(MAP_BOUNDS[1][1]);
  });
});
