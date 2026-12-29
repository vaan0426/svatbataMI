// @vitest-environment node
// Правило: всяка тема (основната и по роли) се чете добре и в CSS и в TypeScript са едни и
// същи теми. Цветовете се четат направо от src/app/globals.css — така, както ги получава
// браузърът: основните от @theme, върху тях общото за темите и блокът на темата.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { dictionary } from "@/i18n";
import { CATEGORY_MODULE } from "@/lib/categories";
import { SHARED_MODULES } from "@/lib/modules";
import { THEME_KEYS, themeOfModule } from "@/lib/themes";

import { baseColors, colorDeclarations, contrast, CSS, luminance } from "../colors";
import { SRC, sourceFiles } from "../files";

// Бавна проба: чете много файлове и при натоварен компютър минава над 5 секунди. Само за този файл.
vi.setConfig({ testTimeout: 30_000 });

type Tokens = Map<string, string>;

const BASE: Tokens = baseColors();

const BLOCKS = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((match) => ({ selector: (match[1] ?? "").trim(), tokens: colorDeclarations(match[2] ?? "") }))
  .filter((block) => block.selector.includes("[data-theme"));

/** Общото за всички теми: връзките и сведенията следват акцента. */
const shared = BLOCKS.find((block) => /\[data-theme\]/.test(block.selector));

const themeBlocks = BLOCKS.flatMap((block) => {
  const key = /\[data-theme="([a-z]+)"\]/.exec(block.selector)?.[1];
  return key ? [{ ...block, key }] : [];
});

/** Токените, както ги вижда елементът: с разчетени var(--color-…). */
function effective(...layers: Array<Tokens | undefined>): Tokens {
  const merged: Tokens = new Map(layers.flatMap((layer) => [...(layer ?? [])]));
  const resolve = (value: string, depth = 0): string => {
    const name = /^var\(--color-([a-z0-9-]+)\)$/.exec(value)?.[1];
    return name && depth < 5 ? resolve(merged.get(name) ?? "", depth + 1) : value;
  };
  return new Map([...merged].map(([name, value]) => [name, resolve(value)]));
}

const THEMES: Array<[string, Tokens]> = [
  ["couple", effective(BASE)],
  ...themeBlocks.map((block): [string, Tokens] => [block.key, effective(BASE, shared?.tokens, block.tokens)]),
];

/**
 * Всеки знак е от един вид; нов знак без вид спира пробата, за да не остане непроверен.
 * Люлякът, зеленото и розовият текст са от посока А „Романтика“ (избор на собственика, 28.12.2026).
 */
const SURFACES = ["page", "surface", "tint", "tint-strong", "lilac", "sage"];
const TEXTS = ["main", "main-dark", "link", "link-hover", "rose", "muted", "muted-strong", "brand", "error", "paid-text"];
/** Текст, който стои само върху своя фон. */
const PAIRS: Array<[text: string, background: string]> = [
  ["success", "success-bg"],
  ["warning", "warning-bg"],
  ["error", "error-bg"],
  ["on-locked", "locked"],
  ["ink", "gold"],
  ["ink", "success-bg"],
  ["ink", "error-bg"],
  ["ink", "info-bg"],
  ["info", "info-bg"],
  // Белите букви върху плътния сливов бутон.
  ["surface", "main"],
];
/** Линии и рисунки: никога текст. */
const DRAWN = /^(line|line-strong|line-control|brand-gold|icon|white|black|(spot|pad|petal|leaf|mod)(-.+)?)$/;

/**
 * Цветовете на рисунките, златото и линиите като букви: text-spot-rose, text-gold, text-line,
 * text-(--color-pad-sage), color: "var(--color-petal-light)". Бледи са (към 2:1 върху бяло).
 */
const PALE = "spot|pad|petal|leaf|mod|line|gold|brand-gold";
const PALE_TEXT = new RegExp(
  [
    `(?<![\\w-])text-(?:${PALE})(?:-[a-z]+)*(?![\\w-])`,
    `(?<![\\w-])text-[\\[(][^\\s\\])]*--color-(?:${PALE})`,
    `(?<![\\w-])color\\s*:\\s*["'\`]?var\\(--color-(?:${PALE})`,
  ].join("|"),
  "g",
);

/** Единствените позволени: цветна икона, не букви. Файл → колко пъти и защо. */
const PALE_ICONS: Record<string, { count: number; reason: string }> = {
  "modules/be/look/LookScreen.tsx": { count: 1, reason: "розовото сърце, което тупти на /vizia" },
};

/** Само тези токени се сменят с темата. */
const THEME_TOKENS = ["line", "line-control", "line-strong", "main", "main-dark", "page", "tint", "tint-strong"];
// Розовото и люлякът са от основната визия: след вход и те следват акцента на ролята.
const SHARED_TOKENS = ["info", "info-bg", "lilac", "link", "link-hover", "rose"];

describe("темите в globals.css", () => {
  it("в TypeScript и в CSS са едни и същи (основната е без свой блок)", () => {
    expect(["couple", ...themeBlocks.map((block) => block.key)].sort()).toEqual([...THEME_KEYS].sort());
  });

  it("всяка тема е в речника на /vizia — и там няма други", () => {
    expect(Object.keys(dictionary.look.themes.roles).sort()).toEqual([...THEME_KEYS].sort());
  });

  it("всеки модул с видове фирми стига до тема", () => {
    for (const code of new Set(Object.values(CATEGORY_MODULE))) {
      const key = themeOfModule(code);
      expect(THEMES.map(([name]) => name), code).toContain(key);
      // Своя тема имат фирмените модули; общите (транспорт, „Други“) — „друга фирма“.
      expect(key, code).toBe(SHARED_MODULES.includes(code) ? "firm" : code.toLowerCase());
    }
  });

  it("темата сменя само акцента и светлите повърхности; марката, текстът и златото остават", () => {
    expect([...(shared?.tokens.keys() ?? [])].sort()).toEqual(SHARED_TOKENS);
    for (const block of themeBlocks) expect([...block.tokens.keys()].sort(), block.key).toEqual(THEME_TOKENS);
  });

  // Преди 28.12.2026 фонът беше чисто бял; с посока А „Романтика“ собственикът избра топъл крем.
  it("кремавият фон, белите карти и сливовата марка в основната тема", () => {
    expect(BASE.get("page")).toBe("#fff9f6");
    expect(BASE.get("surface")).toBe("#ffffff");
    expect(BASE.get("brand")).toBe("#5b2a6e");
  });

  it("всеки цвят има вид: повърхност, текст, двойка или рисунка", () => {
    const known = new Set(["ink", ...SURFACES, ...TEXTS, ...PAIRS.flat()]);
    expect([...BASE.keys()].filter((name) => !known.has(name) && !DRAWN.test(name))).toEqual([]);
  });

  it("с цветовете на рисунките, златото и линиите не се пише текст", () => {
    for (const bad of [
      '<p className="text-spot-rose">',
      '<p className="hover:text-gold">',
      '<p className="text-line">',
      '<p className="text-leaf">',
      '<p className="text-(--color-pad-sage)">',
      '<p className="text-[var(--color-brand-gold)]">',
      '<p style={{ color: "var(--color-petal-light)" }}>',
    ]) {
      expect(bad.match(PALE_TEXT), bad).not.toBeNull();
    }
    expect('<p className="text-left text-ink text-on-locked text-paid-text text-14">'.match(PALE_TEXT)).toBeNull();
    const files = [...sourceFiles("app"), ...sourceFiles("modules"), ...sourceFiles("ui"), "app/globals.css"];
    const found = Object.fromEntries(
      files
        .map((file) => [file, readFileSync(join(SRC, file), "utf8").match(PALE_TEXT)?.length ?? 0] as const)
        .filter(([, count]) => count > 0),
    );
    const allowed = Object.fromEntries(Object.entries(PALE_ICONS).map(([file, use]) => [file, use.count]));
    expect(found, "Бледите цветове са само за рисунки; нова цветна икона се записва тук с причина").toEqual(allowed);
  });

  it("всяка повърхност е светла във всяка тема — тъмен фон няма", () => {
    for (const [key, tokens] of THEMES) {
      for (const name of SURFACES) {
        expect(luminance(tokens.get(name) ?? "#000000"), `${key}: ${name}`).toBeGreaterThan(0.75);
      }
    }
  });

  it("всяка тема стига и до горната и долната лента — само в рамката след вход", () => {
    expect(shared?.selector).toContain("body:has([data-theme-area][data-theme])");
    for (const block of themeBlocks) {
      expect(block.selector).toContain(`body:has([data-theme-area][data-theme="${block.key}"])`);
    }
  });
});

describe("контрастът във всяка тема", () => {
  for (const [key, tokens] of THEMES) {
    it(key, () => {
      const color = (name: string) => {
        const value = tokens.get(name) ?? "";
        expect(value, `${key}: ${name}`).toMatch(/^#[0-9a-f]{6}$/i);
        return value;
      };
      const atLeast = (text: string, background: string, ratio: number) =>
        expect(contrast(color(text), color(background)), `${key}: ${text} върху ${background}`).toBeGreaterThanOrEqual(ratio);
      for (const background of SURFACES) {
        for (const text of TEXTS) atLeast(text, background, 4.5);
        atLeast("ink", background, 7);
      }
      for (const [text, background] of PAIRS) atLeast(text, background, 4.5);
      atLeast("line-control", "surface", 3);
      // Линията на иконите върху всяко петно (WCAG 1.4.11).
      for (const pad of ["rose", "peach", "lilac", "sage", "gold", "sky"]) atLeast("icon", `pad-${pad}`, 3);
    });
  }
});

describe("връзките не разчитат само на цвета", () => {
  // В тема „Екип“ акцентът е почти колкото цвета на текста: удебелена връзка без
  // подчертаване не личи, че се натиска.
  it("всяка връзка, която е само удебелен текст, е подчертана", () => {
    const bare = sourceFiles("").flatMap((file) =>
      [...readFileSync(join(SRC, file), "utf8").matchAll(/<(?:a|Link)\s[^>]*?className="([^"]*)"/g)]
        .map((match) => (match[1] ?? "").split(" "))
        // Връзка с рамка (карта) личи и без подчертаване.
        .filter((classes) => classes.includes("font-bold") && !classes.includes("underline") && !classes.includes("border"))
        .map((classes) => `${file}: ${classes.join(" ")}`),
    );
    expect(bare).toEqual([]);
  });
});
