// @vitest-environment node
// Всеки файл в src/i18n/bg е вързан в речника под същото име.
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { dictionary } from "@/i18n";

import { SRC } from "../files";

describe("речникът", () => {
  it("всяка част от src/i18n/bg е в dictionary", () => {
    const areas = readdirSync(join(SRC, "i18n", "bg"))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => name.replace(/\.ts$/, ""))
      .sort();
    expect(Object.keys(dictionary).sort()).toEqual(areas);
  });

  it("всяко име в dictionary сочи точно към своя файл (не към чужд)", async () => {
    for (const area of Object.keys(dictionary)) {
      const file = (await import(`@/i18n/bg/${area}.ts`)) as Record<string, unknown>;
      expect(dictionary[area as keyof typeof dictionary], area).toBe(file[area]);
    }
  });

  it("частите на строителите на екрани съществуват", () => {
    for (const area of ["home", "search", "firm", "forFirms", "legal", "auth", "wedding", "firmHome", "profile", "look"]) {
      expect(dictionary).toHaveProperty(area);
    }
  });
});
