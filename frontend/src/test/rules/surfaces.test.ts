// @vitest-environment node
// Правило: светла страница без тъмни и без големи наситени повърхности. Решението „бяло,
// лилавото само акцент“ е сменено от собственика на 28.12.2026: избра посока А „Романтика“ —
// топъл крем, меко розови, люлякови и зелени раздели и плътен сливов бутон като ВТОРО
// действие. Затова тук се добави бутонът; всичко останало с bg-main пак са само малки знаци,
// изброени с причина. Екраните и общите части не пишат цвят на ръка — само знаци.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { baseColors, CSS, luminance, namedColors } from "../colors";
import { SRC, sourceFiles } from "../files";

// Бавна проба: чете много файлове и при натоварен компютър минава над 5 секунди. Само за този файл.
vi.setConfig({ testTimeout: 30_000 });

/** Къде bg-main е позволен: файл → колко пъти и защо. */
const MAIN_FILLS: Record<string, { count: number; reason: string }> = {
  "modules/be/frame/AccountMenu.tsx": { count: 1, reason: "лентата от 3 px до избраното в менюто" },
  "ui/Button.tsx": { count: 1, reason: "плътният сливов бутон — второто действие (образец А „Романтика“)" },
  // Точката на избраната двойка: по образеца е розова, но наситеното розово не запълва нищо.
  "modules/be/home/CoupleSlider.tsx": { count: 1, reason: "точката 30×12 px на двойката, която се вижда" },
  "modules/be/home/PlanCard.tsx": { count: 1, reason: "точката от 8 px пред безплатна възможност" },
};

/** Целият код на сайта (без пробите) и стиловете. */
const FILES = [...sourceFiles(""), "app/globals.css"];
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

function filesWith(pattern: RegExp): string[] {
  return FILES.filter((file) => pattern.test(read(file)));
}

/** Местата с цвят, написан на ръка: #rrggbb, rgb(…), hsl(…). */
export function rawColors(text: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  return code.match(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\(/gi) ?? [];
}

/**
 * Тъмните и наситените знаци — смятат се от самите знаци, заедно с цветовете на модулите: нов
 * тъмен цвят се пази сам, без да се дописва тук. main е отделно — той има изброени малки знаци.
 */
const HEAVY = [...baseColors()].filter(([name, hex]) => name !== "main" && luminance(hex) < 0.4).map(([name]) => name);

/**
 * Запълване с тъмен или наситен знак във всеки от записите: bg-ink, from-ink, to-main,
 * bg-(--color-ink), bg-[var(--color-ink)], background: "var(--color-ink)".
 */
export function heavyFills(text: string): string[] {
  const heavy = HEAVY.join("|");
  const any = `${heavy}|main`;
  const forms = [
    `(?<![\\w-])(?:bg-(?:${heavy})|(?:from|via|to)-(?:${any}))(?![\\w-])`,
    `(?<![\\w-])(?:bg|from|via|to)-[\\[(][^\\s\\])]*--color-(?:${any})(?![\\w-])`,
    `(?<![\\w-])background(?:Color|Image|-color|-image)?\\s*:[^;}\\n]*--color-(?:${any})(?![\\w-])`,
  ];
  return forms.flatMap((form) => text.match(new RegExp(form, "g")) ?? []);
}

/** Цвят по име: bg-[black], text-[red], from-[navy], background: "black", color: "red". */
export function namedFills(text: string): string[] {
  const values = [
    ...text.matchAll(/(?<![\w-])(?:bg|from|via|to|text)-\[([^\]\s]*)\]/g),
    ...text.matchAll(
      /(?<![\w-])(?:background(?:Color|Image|-color|-image)?|color)\s*:\s*("[^"]*"|'[^']*'|`[^`]*`|[^;}\n"'`]*)/g,
    ),
  ];
  return values.flatMap((match) => namedColors(match[1] ?? ""));
}

/** Къде кодът на цвят е позволен и защо. */
const RAW_COLORS: Record<string, string> = {
  "app/layout.tsx": "themeColor за браузъра — не чете CSS; сравнява се с фона по-долу",
  "modules/be/look/palette.ts": "мострите на /vizia — palette.test.ts ги сравнява с globals.css",
};

describe("без тъмни и големи наситени повърхности", () => {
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

  it("всеки тъмен или наситен цвят от знаците не запълва нищо (освен bg-main, изброен по-долу)", () => {
    expect(HEAVY).toEqual(
      expect.arrayContaining(["ink", "brand", "rose", "icon", "petal-heart", "leaf-line", "mod-be", "mod-res"]),
    );
    // Заобиколните записи, които пробата трябва да хваща.
    for (const bad of [
      '<div className="bg-mod-be p-10">',
      '<div className="bg-linear-to-b from-ink to-main">',
      '<div className="hover:via-rose">',
      '<div className="bg-(--color-ink)">',
      '<div className="bg-[var(--color-petal-heart)]">',
      '<div className="bg-(color:--color-main)">',
      '<div style={{ backgroundColor: "var(--color-ink)" }}>',
      '<div style={{ background: "linear-gradient(var(--color-page), var(--color-brand))" }}>',
    ]) {
      expect(heavyFills(bad), bad).not.toEqual([]);
    }
    const fine = '<div className="bg-tint bg-(--color-lilac) from-sage to-page text-ink" style={{ background: "var(--color-page)" }}>';
    expect(heavyFills(fine)).toEqual([]);
    expect(FILES.flatMap((file) => heavyFills(read(file)).map((found) => `${file}: ${found}`))).toEqual([]);
  });

  it("екраните и общите части не пишат цвят по име", () => {
    for (const bad of [
      '<div className="bg-[black]">',
      '<div className="bg-[linear-gradient(to_right,navy,white)]">',
      '<div style={{ background: "black" }}>',
      '<div style={{ color: "red" }}>',
      '<p className="text-[gray]">',
      '<div className="[background:black]">',
    ]) {
      expect(namedFills(bad), bad).not.toEqual([]);
    }
    const fine = '<div className="bg-[length:20px] text-[13px]" style={{ background: "transparent", color: info.color }}>';
    expect(namedFills(fine)).toEqual([]);
    const found = [...sourceFiles("app"), ...sourceFiles("modules"), ...sourceFiles("ui")].flatMap((file) =>
      namedFills(read(file)).map((name) => `${file}: ${name}`),
    );
    expect(found, "Цветът се добавя като знак в globals.css").toEqual([]);
  });

  it("в globals.css цвят на ръка има само в знаците и темите, а фонът е само този на страницата", () => {
    const outside = CSS.replace(/@theme\s*\{[^{}]*\}/, "").replace(/[^{}]*\[data-theme[^{}]*\{[^{}]*\}/g, "");
    expect(outside).toContain("@keyframes");
    expect(outside).not.toContain("--color-page:");
    expect(rawColors(outside)).toEqual([]);
    expect([...outside.matchAll(/[a-z-]+\s*:\s*([^;{}]+);/g)].flatMap((match) => namedColors(match[1] ?? ""))).toEqual([]);
    // Единственият фон в целия файл е този на body — и е знакът за страницата.
    const backgrounds = [...CSS.matchAll(/(?<![\w-])background(?:-color|-image)?\s*:\s*([^;}]+)/g)].map((match) => match[1]);
    expect(backgrounds).toEqual(["var(--color-page)"]);
    expect(CSS).toMatch(/(?<![\w-])body\s*\{[^{}]*background:\s*var\(--color-page\);/);
  });

  it("екраните и общите части не пишат цвят на ръка", () => {
    expect(rawColors('<p className="text-[#5b2a6e]" style={{ color: "rgb(1 2 3)" }} />')).toHaveLength(2);
    expect(rawColors('<a href="#dvizhenie">x</a> // #ffffff')).toEqual([]);
    const found = [...sourceFiles("app"), ...sourceFiles("modules"), ...sourceFiles("ui")].filter(
      (file) => rawColors(read(file)).length > 0,
    );
    expect(found, "Цветът се добавя като знак в globals.css").toEqual(Object.keys(RAW_COLORS).sort());
    expect(rawColors(read("app/layout.tsx"))).toEqual([baseColors().get("page")]);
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
