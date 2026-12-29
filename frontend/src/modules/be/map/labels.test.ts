// @vitest-environment node
import { describe, expect, it } from "vitest";

import { placeLabels } from "./labels";

describe("имената на градовете", () => {
  it("далечните са под кръгчето, на един ред", () => {
    const towns = [{ name: "Стара Загора", x: 500, y: 400 }, { name: "Пловдив", x: 200, y: 400 }];
    expect(placeLabels(towns, 22)).toEqual([
      { above: false, wrap: false, shift: 0 },
      { above: false, wrap: false, shift: 0 },
    ]);
  });

  it("близо до чуждо кръгче: име от две думи отива на два реда", () => {
    // Както е на телефон: Пловдив вляво, Велико Търново точно над Стара Загора.
    const towns = [{ name: "Пловдив", x: 131, y: 155 }, { name: "Стара Загора", x: 178, y: 135 }, { name: "Велико Търново", x: 178, y: 87 }];
    expect(placeLabels(towns, 20)[1]).toEqual({ above: false, wrap: true, shift: 1 });
  });

  it("кръгче точно отдолу: името отива над своето", () => {
    const towns = [{ name: "Русе", x: 100, y: 100 }, { name: "Варна", x: 100, y: 140 }];
    expect(placeLabels(towns, 20)[0]).toEqual({ above: true, wrap: false, shift: 0 });
  });
});
