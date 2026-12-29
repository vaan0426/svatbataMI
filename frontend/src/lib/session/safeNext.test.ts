import { describe, expect, it } from "vitest";

import { safeNext } from "./safeNext";

describe("safeNext", () => {
  it("приема път в същия сайт", () => {
    expect(safeNext("/profil")).toBe("/profil");
    expect(safeNext("/tarsene?city=sofia#top")).toBe("/tarsene?city=sofia#top");
    expect(safeNext("/")).toBe("/");
  });

  it("пази филтрите и котвата — от сърцето в търсенето се връщаме при същата фирма", () => {
    const back = "/tarsene?city=sofia&izbrani=venue.3#rezultat-7";
    expect(safeNext(back)).toBe(back);
  });

  it.each([
    ["//evil.example"],
    ["/\\evil.example"],
    ["\\\\evil.example"],
    ["https://evil.example/"],
    ["http:/evil.example"],
    ["javascript:alert(1)"],
    ["evil.example"],
    [" /profil"],
    ["/\tprofil"],
    ["/\n/evil.example"],
    [""],
  ])("отказва %j", (value) => {
    expect(safeNext(value)).toBeNull();
  });

  it("отказва всичко, което не е низ", () => {
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext(null)).toBeNull();
    expect(safeNext(["/profil"])).toBeNull();
    expect(safeNext("/" + "a".repeat(3000))).toBeNull();
  });

  it("кодираните наклонени черти остават път в сайта", () => {
    expect(safeNext("/%2F%2Fevil.example")).toBe("/%2F%2Fevil.example");
  });
});
