// @vitest-environment node
// Цветовете на /vizia трябва да са точно тези от основната тема в src/app/globals.css
// (темите по роли ги пази src/test/rules/themes.test.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { hasMessage } from "@/i18n";
import { SRC } from "@/test/files";

import { BRAND_COLORS, CONTROL_COLORS, DRAWING_COLORS, isLight, RADII, SHADOWS, STATE_COLORS, TYPE_SCALE } from "./palette";

const ALL = [...BRAND_COLORS, ...CONTROL_COLORS, ...STATE_COLORS];

/** Контрастът по WCAG 2: (L1 + 0,05) / (L2 + 0,05). */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const value = hex.replace("#", "");
    const [r, g, bl] = [0, 2, 4].map((i) => {
      const c = parseInt(value.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function cssColors(): Map<string, string> {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
  // Само @theme: блоковете на темите по-долу сменят същите имена.
  const base = /@theme\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const out = new Map<string, string>();
  for (const match of base.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    out.set(match[1] ?? "", (match[2] ?? "").toUpperCase());
  }
  return out;
}

describe("мострите на /vizia", () => {
  const css = cssColors();

  it("всеки цвят е същият като в globals.css", () => {
    for (const swatch of [...ALL, ...DRAWING_COLORS]) {
      expect(css.get(swatch.token), swatch.token).toBe(swatch.hex.toUpperCase());
    }
  });

  it("всеки цвят на сайта (без модулите и черно/бяло) е показан", () => {
    const shown = new Set([...ALL, ...DRAWING_COLORS].map((swatch) => swatch.token));
    const missing = [...css.keys()].filter(
      (token) => !token.startsWith("mod-") && token !== "white" && token !== "black" && !shown.has(token),
    );
    expect(missing).toEqual([]);
  });

  it("всеки текст съществува в речника", () => {
    for (const swatch of ALL) {
      expect(hasMessage(swatch.name), swatch.name).toBe(true);
      expect(hasMessage(swatch.use), swatch.use).toBe(true);
    }
    for (const item of [...TYPE_SCALE, ...RADII, ...SHADOWS]) expect(hasMessage(item.use), item.use).toBe(true);
  });

  it("рамката на полетата се вижда: поне 3:1 върху бяло, крема и мекото розово (WCAG 1.4.11)", () => {
    const control = css.get("line-control") ?? "";
    expect(contrast(control, css.get("surface") ?? "")).toBeGreaterThanOrEqual(3);
    expect(contrast(control, css.get("page") ?? "")).toBeGreaterThanOrEqual(3);
    expect(contrast(control, css.get("tint") ?? "")).toBeGreaterThanOrEqual(3);
    // Старата светла рамка не стига — затова е само за карти и неизбрани филтри.
    expect(contrast(css.get("line-strong") ?? "", css.get("surface") ?? "")).toBeLessThan(3);
    // Числото, написано на /vizia.
    expect(contrast(control, "#FFFFFF").toFixed(2)).toBe("4.37");
  });

  it("светлите мостри получават рамка", () => {
    expect(isLight("#FFFFFF")).toBe(true);
    expect(isLight("#FCEAED")).toBe(true);
    expect(isLight("#2B1B33")).toBe(false);
  });
});
