// @vitest-environment node
// Правило: всяка тема (основната и по роли) се чете добре и в CSS и в TypeScript са едни и
// същи теми. Цветовете се четат направо от src/app/globals.css — така, както ги получава
// браузърът: основните от @theme, върху тях общото за темите и блокът на темата.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { dictionary } from "@/i18n";
import { CATEGORY_MODULE } from "@/lib/categories";
import { SHARED_MODULES } from "@/lib/modules";
import { THEME_KEYS, themeOfModule } from "@/lib/themes";

import { SRC, sourceFiles } from "../files";

type Tokens = Map<string, string>;

const CSS = readFileSync(join(SRC, "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** --color-… декларациите в тялото на един блок. */
function declarations(body: string): Tokens {
  const out: Tokens = new Map();
  for (const match of body.matchAll(/--color-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    out.set(match[1] ?? "", (match[2] ?? "").trim());
  }
  return out;
}

const BASE = declarations(/@theme\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? "");

const BLOCKS = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((match) => ({ selector: (match[1] ?? "").trim(), tokens: declarations(match[2] ?? "") }))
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

/** Контрастът по WCAG 2: (L1 + 0,05) / (L2 + 0,05). */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["page", "surface", "tint", "tint-strong"];

/** Само тези токени се сменят с темата. */
const THEME_TOKENS = ["line", "line-control", "line-strong", "main", "main-dark", "page", "tint", "tint-strong"];
const SHARED_TOKENS = ["info", "info-bg", "link", "link-hover"];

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

  it("белият фон и лилавата марка в основната тема", () => {
    expect(BASE.get("page")).toBe("#ffffff");
    expect(BASE.get("brand")).toBe("#5b2a6e");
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
        for (const text of ["main", "main-dark", "link", "link-hover", "muted", "muted-strong", "brand"]) {
          atLeast(text, background, 4.5);
        }
        atLeast("ink", background, 7);
      }
      atLeast("line-control", "surface", 3);
      atLeast("ink", "gold", 4.5);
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
