// @vitest-environment node
// Правило: сайтът е бял, лилавото (акцентът) е само акцент. Няма тъмни повърхности, а с
// bg-main се запълват само малки знаци — изброени тук, всеки с причината си.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SRC, sourceFiles } from "../files";

/** Къде bg-main е позволен: файл → колко пъти и защо. */
const MAIN_FILLS: Record<string, { count: number; reason: string }> = {
  "modules/be/frame/AccountMenu.tsx": { count: 1, reason: "лентата от 3 px до избраното в менюто" },
  "modules/be/home/PlanCard.tsx": { count: 1, reason: "точката от 8 px пред безплатна възможност" },
};

/** Целият код на сайта (без пробите) и стиловете. */
const FILES = [...sourceFiles(""), "app/globals.css"];
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

function filesWith(pattern: RegExp): string[] {
  return FILES.filter((file) => pattern.test(read(file)));
}

describe("без тъмни и лилави повърхности", () => {
  it("пробата чете екраните, общите части и стиловете", () => {
    expect(FILES).toContain("ui/Card.tsx");
    expect(FILES).toContain("modules/mg/wedding/WeddingHero.tsx");
    expect(FILES).toContain("app/(account)/layout.tsx");
  });

  it("никъде няма bg-main-dark, bg-night и „тъмна повърхност“", () => {
    expect(filesWith(/bg-main-dark|bg-night|data-surface/)).toEqual([]);
    expect(filesWith(/color-night|color-on-dark|text-on-dark/)).toEqual([]);
  });

  it("никъде няма друго тъмно или лилаво запълване", () => {
    expect(filesWith(/(?<![\w-])bg-(brand|ink|black|link|link-hover|muted|muted-strong|info)(?![\w-])/)).toEqual([]);
    expect(filesWith(/bg-\[(var\()?--color-(main|main-dark|brand|ink)/)).toEqual([]);
  });

  it("bg-main е само в изброените малки знаци", () => {
    const found = Object.fromEntries(
      FILES.map((file) => [file, read(file).match(/(?<![\w-])bg-main(?![\w-])/g)?.length ?? 0] as const).filter(
        ([, count]) => count > 0,
      ),
    );
    const allowed = Object.fromEntries(Object.entries(MAIN_FILLS).map(([file, fill]) => [file, fill.count]));
    expect(found, "Голяма повърхност не се запълва с акцента; нов малък знак се записва тук с причина").toEqual(allowed);
  });
});
