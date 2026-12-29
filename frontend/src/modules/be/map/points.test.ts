// @vitest-environment node
import { describe, expect, it } from "vitest";

import { firm, SAMPLE } from "@/test/mapData";

import { gatherByTown, placeAll, selectFirms, splitByPlace } from "./points";

describe("точките на картата", () => {
  const places = placeAll(SAMPLE);

  it("фирма без място остава в града си и не се губи", () => {
    expect(places.firms).toHaveLength(4);
    const { exact, byTown } = splitByPlace(places.firms);
    expect(exact.map((item) => item.id)).toEqual([1, 3, 4]);
    expect(byTown.map((item) => item.id)).toEqual([2]);
    expect(gatherByTown(places.towns, places.firms).map(({ town, count }) => [town.slug, count])).toEqual([
      ["sofia", 3],
      ["plovdiv", 1],
    ]);
  });

  it("отсява по вид и град; град без такъв вид няма кръгче", () => {
    expect(selectFirms(places.firms, "venue", null).map((item) => item.id)).toEqual([1, 3]);
    expect(selectFirms(places.firms, "venue", "plovdiv").map((item) => item.id)).toEqual([3]);
    expect(selectFirms(places.firms, "", "").length).toBe(4);
    expect(gatherByTown(places.towns, selectFirms(places.firms, "dj", null)).map(({ town }) => town.slug)).toEqual(["sofia"]);
  });

  it("непознат вид става „Други“; град извън рисунката отпада с фирмите си", () => {
    const odd = placeAll({
      cities: [...SAMPLE.cities, { slug: "far", name: "Far", latitude: 48.2, longitude: 16.4 }],
      firms: [firm(9, { category: "unicorn" }), firm(10, { city: "far" }), firm(11, { city: "missing" })],
    });
    expect(odd.towns.map((town) => town.slug)).toEqual(["sofia", "plovdiv"]);
    expect(odd.firms.map((item) => [item.id, item.kind])).toEqual([[9, "other"]]);
  });
});
