import { describe, expect, it } from "vitest";

import { newInquiryHref } from "@/lib/routes";

import { choiceBlock, EMPTY_CHOICE, formatChoice, MAX_READ_FIRMS, parseChoice, parseFirmIds, toggleChoice } from "./choice";
import { readCarried, withCarried } from "./searchHrefs";

describe("изборът на фирми в адреса", () => {
  it("номерата: без повторения, без боклук и не повече от разумното", () => {
    expect(parseFirmIds("12.15.12.abc.0.-3.7")).toEqual([12, 15, 7]);
    expect(parseFirmIds(["4.5", "9"])).toEqual([4, 5]);
    expect(parseFirmIds(undefined)).toEqual([]);
    expect(parseFirmIds(Array.from({ length: 100 }, (_, i) => i + 1).join("."))).toHaveLength(MAX_READ_FIRMS);
  });

  it("видът и номерата се четат обратно; сгрешеното е празен избор", () => {
    expect(parseChoice("venue.12.15")).toEqual({ kind: "venue", ids: [12, 15] });
    expect(formatChoice({ kind: "venue", ids: [12, 15] })).toBe("venue.12.15");
    for (const bad of [null, "", "venue", "12.15", ".12", "Ve<nue>.1", "venue.abc"]) {
      expect(parseChoice(bad), String(bad)).toEqual(EMPTY_CHOICE);
    }
    expect(formatChoice(EMPTY_CHOICE)).toBe("");
  });

  it("втори вид не се добавя, нито повече от границата", () => {
    const two = { kind: "venue", ids: [1, 2] };
    expect(choiceBlock(two, 3, "photo", 5)).toBe("kind");
    expect(toggleChoice(two, 3, "photo", 5)).toBe(two);
    expect(choiceBlock(two, 3, "venue", 2)).toBe("full");
    expect(toggleChoice(two, 3, "venue", 2)).toBe(two);
    // Вече избраната винаги може да се махне.
    expect(choiceBlock(two, 2, "venue", 1)).toBeNull();
    expect(toggleChoice(two, 3, "venue", 3)).toEqual({ kind: "venue", ids: [1, 2, 3] });
  });

  it("махнатата последна фирма освобождава и вида", () => {
    expect(toggleChoice({ kind: "venue", ids: [1] }, 1, "venue", 5)).toEqual(EMPTY_CHOICE);
    expect(toggleChoice(EMPTY_CHOICE, 9, "photo", 5)).toEqual({ kind: "photo", ids: [9] });
  });

  it("адресите", () => {
    expect(newInquiryHref([12, 15])).toBe("/moyata-svatba/zapitvania/novo?firmi=12.15");
    expect(newInquiryHref([12], 7)).toBe("/moyata-svatba/zapitvania/novo?firmi=12&zadacha=7");
    expect(newInquiryHref([])).toBe("/moyata-svatba/zapitvania/novo");
    expect(withCarried("/tarsene", { choice: "venue.1", task: null })).toBe("/tarsene?izbrani=venue.1");
    expect(withCarried("/tarsene?page=2", { choice: "venue.1", task: 7 })).toBe("/tarsene?page=2&izbrani=venue.1&zadacha=7");
    expect(withCarried("/tarsene?page=2", { choice: "", task: null })).toBe("/tarsene?page=2");
    // Сгрешеното от адреса не пътува нататък.
    expect(readCarried(new URLSearchParams("izbrani=venue.x&zadacha=7a"))).toEqual({ choice: "", task: null });
  });
});
