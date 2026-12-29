// @vitest-environment node
import { describe, expect, it } from "vitest";

import { coversCentre, townSpacing } from "./marks";

describe("значките", () => {
  it("надписът за центъра се крие само когато игла стои върху него", () => {
    const centre = { x: 300, y: 200 };
    expect(coversCentre([{ x: 300, y: 225 }], centre)).toBe(true);
    expect(coversCentre([{ x: 250, y: 260 }], centre)).toBe(true);
    expect(coversCentre([{ x: 300, y: 150 }, { x: 420, y: 225 }, { x: 300, y: 300 }], centre)).toBe(false);
    expect(coversCentre([], centre)).toBe(false);
  });

  it("на телефон кръгчетата на градовете стоят по-близо", () => {
    expect(townSpacing({ width: 340, height: 224 })).toBe(40);
    expect(townSpacing({ width: 960, height: 632 })).toBe(48);
  });
});
