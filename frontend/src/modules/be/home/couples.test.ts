// @vitest-environment node
import { describe, expect, it } from "vitest";

import { coupleNames, fairOrder, safeAddress } from "./couples";

const at = (minute: number) => new Date(minute * 60_000);

describe("fairOrder", () => {
  it("за всяка поредица от минути всяка двойка е първа еднакво често; никоя не се губи", () => {
    const first = Array.from({ length: 30 }, (_, minute) => fairOrder(["a", "b", "c"], at(minute))[0]);
    for (const id of ["a", "b", "c"]) expect(first.filter((one) => one === id)).toHaveLength(10);
    expect(fairOrder(["a", "b", "c"], at(1))).toEqual(["b", "c", "a"]);
  });

  it("в една и съща минута редът е един и същ; една или никоя двойка — без промяна", () => {
    expect(fairOrder(["a", "b"], new Date(61_000))).toEqual(fairOrder(["a", "b"], new Date(119_000)));
    expect(fairOrder(["a"], at(5))).toEqual(["a"]);
    expect(fairOrder([], at(5))).toEqual([]);
  });
});

describe("safeAddress", () => {
  it("път в сайта и http(s) минават; всичко друго — не", () => {
    expect(safeAddress("/photos/free/a.jpg")).toBe("/photos/free/a.jpg");
    expect(safeAddress("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
    for (const bad of ["javascript:alert(1)", "//evil.example", "/\\evil.example", "data:text/html,x", "", null, undefined]) {
      expect(safeAddress(bad), String(bad)).toBeNull();
    }
  });
});

it("имената на двойката", () => {
  expect(coupleNames({ first_name: "Мария", second_name: "Георги" })).toBe("Мария и Георги");
});
