// @vitest-environment node
import { describe, expect, it } from "vitest";

import { project } from "./project";
import { kmBetween, MIN_VIEW_WIDTH, nearTown, TOWN_RADIUS_KM, toStage, townView, WHOLE_VIEW } from "./view";

const inView = (view: { x: number; y: number; width: number; height: number }, point: { x: number; y: number }) =>
  point.x > view.x && point.x < view.x + view.width && point.y > view.y && point.y < view.y + view.height;

describe("приближаване към град", () => {
  const centre = { x: 163, y: 336 };

  it("всички точки са вътре, с поле, и изгледът пази съотношението на сцената", () => {
    const points = [{ x: 159, y: 331 }, { x: 168, y: 342 }];
    for (const aspect of [1000 / 658, 4 / 5]) {
      const view = townView(centre, points, aspect);
      expect(view.width / view.height).toBeCloseTo(aspect, 5);
      for (const point of [centre, ...points]) expect(inView(view, point)).toBe(true);
      expect(view.width).toBeLessThan(40);
    }
  });

  it("град само с една фирма или без точни места не се увеличава безкрайно", () => {
    expect(townView(centre, [], 1.5).width).toBe(MIN_VIEW_WIDTH);
    expect(townView(centre, [centre], 1.5).width).toBe(MIN_VIEW_WIDTH);
  });

  it("точка от рисунката пада на вярното място върху сцената", () => {
    expect(toStage({ x: 500, y: 328.85 }, WHOLE_VIEW, { width: 500, height: 328.85 })).toEqual({ x: 250, y: 164.425 });
    // По-тясна сцена: един мащаб и по двете оси, рисунката е в средата.
    expect(toStage({ x: 0, y: 0 }, WHOLE_VIEW, { width: 1000, height: 857.7 })).toEqual({ x: 0, y: 100 });
  });
});

describe("кое е край града", () => {
  const sofia = project(42.6977, 23.3219);

  it("разстоянието от рисунката е в километри", () => {
    // 0,1 градуса ширина са около 11 км; 0,1 градуса дължина на тази ширина — около 8 км.
    expect(kmBetween(sofia, project(42.7977, 23.3219))).toBeCloseTo(11.1, 0);
    expect(kmBetween(sofia, project(42.6977, 23.4219))).toBeCloseTo(8.2, 0);
  });

  it("за приближаването се взимат фирмите край града; ако край него няма нито една — всички", () => {
    const close = project(42.71, 23.34);
    const far = project(42.47, 23.58);
    expect(kmBetween(sofia, far)).toBeGreaterThan(TOWN_RADIUS_KM);
    expect(nearTown(sofia, [close, far])).toEqual([close]);
    expect(nearTown(sofia, [far])).toEqual([far]);
    expect(nearTown(sofia, [])).toEqual([]);
  });
});
