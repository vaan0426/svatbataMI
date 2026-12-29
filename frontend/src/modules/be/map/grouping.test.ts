// @vitest-environment node
import { describe, expect, it } from "vitest";

import { firm } from "@/test/mapData";

import { fanOut, GROUP_RADIUS, groupNearby, type LocatedFirm } from "./grouping";
import { worldPoint } from "./mercator";
import { PIN_SPACING } from "./marks";

const at = (id: number, latitude: number, longitude: number): LocatedFirm => ({
  ...firm(id, { latitude, longitude }),
  kind: "venue",
  at: { latitude, longitude },
});

/** 200 фирми в един град, по решетка от около 4 км. */
const CROWD = Array.from({ length: 200 }, (_, index) =>
  at(index + 1, 42.68 + (index % 20) * 0.002, 23.3 + Math.floor(index / 20) * 0.005),
);

const ids = (groups: ReturnType<typeof groupNearby>) => groups.map((group) => group.firms.map((item) => item.id));

describe("групирането на близките фирми", () => {
  it("всяка фирма е точно в една група, колкото и да са", () => {
    for (const zoom of [9, 11.3, 13, 16.9]) {
      const all = ids(groupNearby(CROWD, zoom)).flat();
      expect(all.length).toBe(200);
      expect(new Set(all).size).toBe(200);
    }
  });

  it("групите са поне на една значка разстояние и се разделят с приближаването", () => {
    const zoom = 12.4;
    const groups = groupNearby(CROWD, zoom);
    const points = groups.map((group) => worldPoint(group.at, zoom));
    for (let a = 0; a < points.length; a += 1) {
      for (let b = a + 1; b < points.length; b += 1) {
        expect(Math.hypot(points[a]!.x - points[b]!.x, points[a]!.y - points[b]!.y)).toBeGreaterThanOrEqual(GROUP_RADIUS);
      }
    }
    expect(groupNearby(CROWD, 14).length).toBeGreaterThan(groups.length);
    expect(groupNearby(CROWD, 9)).toHaveLength(1);
  });

  it("при дребна промяна на приближението и в друг ред групите са същите", () => {
    const first = ids(groupNearby(CROWD, 12.05));
    expect(ids(groupNearby(CROWD, 12.45))).toEqual(first);
    expect(ids(groupNearby([...CROWD].reverse(), 12.05))).toEqual(first);
  });

  it("отворената фирма никога не се крие в група", () => {
    const groups = groupNearby(CROWD, 9, { alone: 57 });
    expect(ids(groups).find((group) => group.includes(57))).toEqual([57]);
    expect(ids(groups).flat()).toHaveLength(200);
  });

  it("отблизо фирмите на едно място застават една до друга; другите не мърдат", () => {
    const same = [at(1, 42.7, 23.32), at(2, 42.7, 23.32), at(3, 42.7, 23.32), at(4, 42.71, 23.34)];
    const moved = fanOut(same, 17, PIN_SPACING);
    expect([...moved.keys()].sort()).toEqual([2, 3]);
    const [x, y] = moved.get(2)!;
    expect(Math.hypot(x, y)).toBeGreaterThanOrEqual(PIN_SPACING - 1);
    expect(moved.get(3)).not.toEqual(moved.get(2));
  });
});
