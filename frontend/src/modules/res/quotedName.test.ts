import { describe, expect, it } from "vitest";

import { res } from "@/i18n/bg/res";

import { quotedName } from "./quotedName";

// Име на зала, меню или ястие, в което вече има кавички, не се огражда втори път.

function texts(node: unknown, path: string): Array<[string, string]> {
  if (typeof node === "string") return [[path, node]];
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => texts(value, `${path}.${key}`));
}

describe("quotedName", () => {
  it.each([
    ["Лятна градина", "„Лятна градина“"],
    ["Меню „Проба“", "Меню „Проба“"],
    ["Зала \"Лозята\"", "Зала \"Лозята\""],
    ["Зала «Лозята»", "Зала «Лозята»"],
  ])("%s → %s", (name, shown) => {
    expect(quotedName(name)).toBe(shown);
  });

  it("никое изречение на ресторанта не слага свои кавички около име — само quotedName", () => {
    const own = texts(res, "res").filter(([, text]) => text.includes("„{name}“"));
    expect(own.map(([path]) => path)).toEqual(["res.quoted"]);
  });
});
