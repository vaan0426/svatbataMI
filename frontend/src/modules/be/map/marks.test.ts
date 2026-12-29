// @vitest-environment node
import { describe, expect, it } from "vitest";

import { firm } from "@/test/mapData";

import { firmLabel, townRadius, townSpacing } from "./marks";

describe("значките", () => {
  const real = { ...firm(1, { name: "Липите" }), kind: "venue" as const, at: null };

  it("пълното име: вид, фирма и град; примерната го казва", () => {
    expect(firmLabel(real, "Пловдив")).toBe("Ресторант Липите, Пловдив");
    expect(firmLabel({ ...real, is_demo: true }, "Пловдив")).toBe("Ресторант Липите, Пловдив, примерна фирма");
  });

  it("на телефон кръгчетата на градовете стоят по-близо", () => {
    expect([townSpacing(340), townRadius(340)]).toEqual([40, 20]);
    expect([townSpacing(960), townRadius(960)]).toEqual([48, 22]);
  });
});
