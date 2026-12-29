// @vitest-environment node
import { describe, expect, it } from "vitest";

import { BORDERS_PATH, COAST_PATH, MAP_HEIGHT, MAP_WIDTH, OUTLINE_PATH } from "./geometry";
import { placeOf, project } from "./project";

describe("проекцията", () => {
  it("София и Варна падат на местата си върху рисунката", () => {
    const sofia = project(42.6977, 23.3219);
    expect([Math.round(sofia.x), Math.round(sofia.y)]).toEqual([163, 336]);
    const varna = project(43.2141, 27.9147);
    expect([Math.round(varna.x), Math.round(varna.y)]).toEqual([882, 226]);
  });

  it("рисунката има граница, области и бряг в размера си", () => {
    expect([MAP_WIDTH, MAP_HEIGHT]).toEqual([1000, 657.7]);
    for (const path of [OUTLINE_PATH, BORDERS_PATH, COAST_PATH]) expect(path.startsWith("M")).toBe(true);
  });

  it("липсващо, половин или чуждо място не се рисува", () => {
    expect(placeOf(null, null)).toBeNull();
    expect(placeOf(42.7, null)).toBeNull();
    expect(placeOf(undefined, 23.3)).toBeNull();
    expect(placeOf(Number.NaN, 23.3)).toBeNull();
    // Разменени ширина и дължина и град извън страната.
    expect(placeOf(23.3, 42.7)).toBeNull();
    expect(placeOf(48.2, 16.4)).toBeNull();
    expect(placeOf(42.7, 23.3)).not.toBeNull();
  });
});
