// @vitest-environment node
// Правило: движението е само украса. Едно правило prefers-reduced-motion спира всеки клас с
// анимация, същото прави и бутонът в долната лента (:root[data-motion="off"]), без анимация нищо
// не е скрито, а анимациите са само в globals.css (без JavaScript).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CSS } from "../colors";
import { SRC, sourceFiles } from "../files";

/** Тялото на блока, който започва след index (с вложените в него). */
function blockAt(css: string, index: number): string {
  const start = css.indexOf("{", index) + 1;
  let depth = 1;
  let end = start;
  while (depth > 0 && end < css.length) {
    if (css[end] === "{") depth += 1;
    if (css[end] === "}") depth -= 1;
    end += 1;
  }
  return css.slice(start, end - 1);
}

const REDUCED = [...CSS.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)].map((match) => blockAt(CSS, match.index));
const KEYFRAMES = [...CSS.matchAll(/@keyframes ([\w-]+)/g)].map((match) => ({ name: match[1] ?? "", body: blockAt(CSS, match.index) }));
/** Правилото на бутона „Спрете движението“: списъкът със селектори и тялото му. */
const OFF = [...CSS.matchAll(/(:root\[data-motion="off"\][^{}]*)\{([^{}]*)\}/g)].map((match) => ({
  whole: match[0],
  selectors: (match[1] ?? "").split(",").map((selector) => selector.trim()),
  body: match[2] ?? "",
}));
/** Стиловете без кадрите и без двете правила, които спират всичко. */
const RULES = [...KEYFRAMES.map((frames) => frames.body), ...REDUCED, ...OFF.map((rule) => rule.whole)].reduce(
  (css, body) => css.replace(body, ""),
  CSS,
);
const ANIMATED = [...RULES.matchAll(/([^{};]+)\{([^{}]*\banimation\s*:[^{}]*)\}/g)].map((match) => ({
  selector: (match[1] ?? "").trim(),
  body: match[2] ?? "",
}));

/** Класовете на Tailwind с движение, които сайтът ползва. */
const TAILWIND_MOTION = ["animate-pulse", "animate-spin"];

describe("по-малко движение", () => {
  it("едно правило, за всеки елемент, спира анимациите и преходите", () => {
    expect(REDUCED).toHaveLength(1);
    const body = REDUCED[0]?.replace(/\s+/g, " ") ?? "";
    expect(body).toMatch(/^ ?\*, \*::before, \*::after \{/);
    expect(body).toContain("animation: none !important");
    expect(body).toContain("transition: none !important");
  });

  it("правилото покрива всеки клас с анимация: никой не го надвива с !important", () => {
    expect(ANIMATED.length).toBeGreaterThanOrEqual(12);
    for (const rule of ANIMATED) {
      expect(rule.selector, rule.selector).toMatch(/\.motion-[a-z]+/);
      expect(rule.body, rule.selector).not.toContain("!important");
    }
    // В слоя base е !important на правилото — той е по-силен и от класовете извън слоевете.
    expect(CSS.indexOf("@layer base")).toBeLessThan(CSS.indexOf("prefers-reduced-motion: reduce"));
  });

  it("бутонът в долната лента спира точно същото: едно правило за всеки елемент", () => {
    expect(OFF).toHaveLength(1);
    const { selectors, body } = OFF[0] ?? { selectors: [], body: "" };
    const off = ':root[data-motion="off"]';
    expect(selectors).toEqual([off, `${off} *`, `${off} *::before`, `${off} *::after`]);
    const declarations = (css: string) => [...css.matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].map((match) => `${match[1]}: ${match[2]}`);
    expect(declarations(body)).toEqual([
      "animation: none !important",
      "transition: none !important",
      "scroll-behavior: auto !important",
    ]);
    expect(declarations(body)).toEqual(declarations(REDUCED[0] ?? ""));
    // И двете са в слоя base — там !important е по-силно от класовете извън слоевете.
    const base = blockAt(CSS, CSS.indexOf("@layer base"));
    expect(base).toContain(OFF[0]?.whole ?? "?");
    expect(base).toContain("prefers-reduced-motion: reduce");
  });

  it("преместването при посочване не важи и след спиране с бутона", () => {
    const hover = /@media \(hover: hover\) and \(prefers-reduced-motion: no-preference\)/.exec(CSS);
    const selectors = [...blockAt(CSS, hover?.index ?? 0).matchAll(/([^{}]+)\{[^{}]*\}/g)].map((match) => (match[1] ?? "").trim());
    expect(selectors.length).toBeGreaterThanOrEqual(7);
    for (const selector of selectors) expect(selector.startsWith(':root:not([data-motion="off"]) '), selector).toBe(true);
  });

  it("признакът data-motion се пише само от основната рамка; кодът иначе само го чете", () => {
    const writes = /data-motion\s*=|dataset\.motion\s*=(?!=)|(?:set|toggle|remove)Attribute\(\s*["']data-motion/;
    const writers = sourceFiles("").filter((file) => writes.test(readFileSync(join(SRC, file), "utf8")));
    expect(writers).toEqual(["app/layout.tsx"]);
  });

  it("преместването при посочване е само за хора без тази настройка", () => {
    const hover = /@media \(hover: hover\) and \(prefers-reduced-motion: no-preference\)/.exec(CSS);
    const inside = blockAt(CSS, hover?.index ?? 0);
    const moving = [...RULES.matchAll(/([^{};]*:hover[^{};]*)\{([^{}]*transform:[^{}]*)\}/g)].map((match) => (match[1] ?? "").trim());
    expect(moving.length).toBeGreaterThanOrEqual(2);
    for (const selector of moving) expect(inside).toContain(selector);
  });
});

describe("нищо не чака анимация, за да се види", () => {
  it("никой кадър не скрива напълно", () => {
    expect(KEYFRAMES.length).toBeGreaterThanOrEqual(12);
    for (const frames of KEYFRAMES) {
      expect(frames.body, frames.name).not.toMatch(/visibility|display|clip-path/);
      for (const match of frames.body.matchAll(/opacity:\s*([\d.]+)/g)) {
        expect(Number(match[1]), frames.name).toBeGreaterThanOrEqual(0.3);
      }
    }
  });

  it("класовете с движение не скриват и не чакат със запълване назад", () => {
    for (const rule of ANIMATED) {
      expect(rule.body, rule.selector).not.toMatch(/opacity|visibility|\b(both|backwards)\b/);
    }
  });

  it("всеки кадър се ползва и всеки ползван кадър го има", () => {
    const used = new Set(ANIMATED.map((rule) => /animation\s*:\s*([\w-]+)/.exec(rule.body)?.[1]));
    expect([...used].sort()).toEqual(KEYFRAMES.map((frames) => frames.name).sort());
  });
});

describe("екраните ползват само познатите класове", () => {
  const classes = new Set([...RULES.matchAll(/\.(motion-[a-z]+)/g)].map((match) => match[1]));
  const files = [...sourceFiles("app"), ...sourceFiles("modules"), ...sourceFiles("ui")];

  it("всеки motion-… клас в кода е описан в globals.css", () => {
    const unknown = files.flatMap((file) =>
      [...readFileSync(join(SRC, file), "utf8").matchAll(/(?<![\w-])(motion-(?!safe|reduce)[a-z]+)/g)]
        .filter((match) => !classes.has(match[1] ?? ""))
        .map((match) => `${file}: ${match[1]}`),
    );
    expect(unknown).toEqual([]);
  });

  it("друго движение няма: нито animate-[…], нито анимация от JavaScript", () => {
    const other = files.flatMap((file) => {
      const text = readFileSync(join(SRC, file), "utf8");
      const tailwind = [...text.matchAll(/(?<![\w-])animate-[\w[-]+/g)].map((match) => match[0]);
      const js = /requestAnimationFrame|\.animate\(|animation:/.test(text) ? ["JavaScript"] : [];
      return [...tailwind.filter((name) => !TAILWIND_MOTION.includes(name)), ...js].map((name) => `${file}: ${name}`);
    });
    expect(other).toEqual([]);
  });
});
