// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { townCamera } from "./camera";
import { boundsOf, inBox, nearTown, TOWN_RADIUS_KM, TOWN_ZOOM_EMPTY, townInView } from "./view";

const sofia = { latitude: 42.6977, longitude: 23.3219 };
const plovdiv = { latitude: 42.1354, longitude: 24.7453 };

describe("кое е край града", () => {
  const close = { latitude: 42.71, longitude: 23.34 };
  const far = { latitude: 42.47, longitude: 23.58 };

  it("за приближаването се взимат фирмите край града; ако край него няма нито една — всички", () => {
    expect(nearTown(sofia, [close, far])).toEqual([close]);
    expect(nearTown(sofia, [far])).toEqual([far]);
    expect(nearTown(sofia, [])).toEqual([]);
    expect(TOWN_RADIUS_KM).toBe(10);
  });

  it("кутията около местата е в реда на библиотеката: [[запад, юг], [изток, север]]", () => {
    expect(boundsOf([close, far])).toEqual([[23.34, 42.47], [23.58, 42.71]]);
    expect(boundsOf([])).toBeNull();
  });

  it("в кутията или съвсем до нея", () => {
    const box: [[number, number], [number, number]] = [[23, 42], [24, 43]];
    expect(inBox(sofia, box)).toBe(true);
    expect(inBox({ latitude: 42.5, longitude: 24.1 }, box)).toBe(true);
    expect(inBox({ latitude: 42.5, longitude: 24.5 }, box)).toBe(false);
    expect(inBox({ latitude: 41.5, longitude: 23.5 }, box)).toBe(false);
  });
});

describe("градът пред очите", () => {
  const towns = [{ slug: "sofia", at: sofia }, { slug: "plovdiv", at: plovdiv }];

  it("отблизо е най-близкият до средата; отдалеч никой", () => {
    expect(townInView(towns, { latitude: 42.2, longitude: 24.6 }, 12)?.slug).toBe("plovdiv");
    expect(townInView(towns, { latitude: 42.7, longitude: 23.4 }, 9)?.slug).toBe("sofia");
    expect(townInView(towns, sofia, 8.9)).toBeNull();
    expect(townInView([], sofia, 12)).toBeNull();
  });
});

describe("камерата за един град", () => {
  const map = (zoom: number) => ({ cameraForBounds: vi.fn(() => ({ center: [23.3, 42.7] as [number, number], zoom })) });

  it("не се приближава до вратата и не остава при кръгчетата", () => {
    expect(townCamera(map(17), sofia, [sofia]).zoom).toBe(15);
    expect(townCamera(map(6), sofia, [sofia]).zoom).toBe(9.5);
    expect(townCamera(map(12), sofia, [sofia]).zoom).toBe(12);
  });

  it("само фирмите край центъра влизат в кутията", () => {
    const fake = map(12);
    townCamera(fake, sofia, [{ latitude: 42.71, longitude: 23.34 }, { latitude: 42.47, longitude: 23.58 }]);
    expect(fake.cameraForBounds).toHaveBeenCalledWith([[23.34, 42.71], [23.34, 42.71]], expect.anything());
  });

  it("град без точни места се показва край центъра си", () => {
    const fake = map(12);
    expect(townCamera(fake, sofia, [])).toEqual({ center: [23.3219, 42.6977], zoom: TOWN_ZOOM_EMPTY });
    expect(fake.cameraForBounds).not.toHaveBeenCalled();
  });
});
