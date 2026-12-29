// @vitest-environment node
// Правило: в src/app, src/modules, src/ui, src/lib и src/proxy.ts няма текст на кирилица в кода —
// всеки видим текст е в речника (src/i18n/bg). Коментарите на български са позволени
// (те не са част от дървото на кода, затова пробата ги прескача).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { SRC, sourceFiles } from "../files";

// Бавна проба: чете много файлове и при натоварен компютър минава над 5 секунди. Само за този файл.
vi.setConfig({ testTimeout: 30_000 });

const CYRILLIC = /[\u0400-\u04FF]/;

/** Текстът на низ или на текст в JSX, както ще излезе („\u0417“ → „З“); иначе null. */
function cookedText(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) return node.text;
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return node.text;
  return null;
}

/**
 * Местата в дървото на кода (низове, текст в JSX, имена), в които има кирилица.
 * Низовете се проверяват след разчитане на \u-кодовете — „\u0414\u0435\u043d“ също се хваща.
 */
export function cyrillicInCode(fileName: string, text: string): string[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const report = (node: ts.Node, piece: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    found.push(`${fileName}:${line + 1}: ${piece.trim().slice(0, 60)}`);
  };
  const visit = (node: ts.Node) => {
    const cooked = cookedText(node);
    if (cooked !== null) {
      if (CYRILLIC.test(cooked)) report(node, cooked);
      return;
    }
    let hasChildren = false;
    ts.forEachChild(node, (child) => {
      hasChildren = true;
      visit(child);
    });
    if (!hasChildren) {
      const piece = node.getText(source);
      if (CYRILLIC.test(piece)) report(node, piece);
    }
  };
  visit(source);
  return found;
}

const SCANNED_FOLDERS = ["app", "modules", "ui", "lib"] as const;
const SCANNED_FILES = ["proxy.ts"] as const;

describe("няма кирилица в кода на екраните", () => {
  it("пробата хваща низ и текст в JSX, но не и коментар", () => {
    expect(cyrillicInCode("a.tsx", 'const a = "Здравей";')).toHaveLength(1);
    expect(cyrillicInCode("a.tsx", "const b = <p>Здравей</p>;")).toHaveLength(1);
    expect(cyrillicInCode("a.tsx", "const c = `x ${1} Здравей`;")).toHaveLength(1);
    expect(cyrillicInCode("a.tsx", "// Коментар\n/* Още */ const d = 1; /** Документ */")).toHaveLength(0);
  });

  it("пробата хваща и кирилица, записана с \\u-кодове", () => {
    expect(cyrillicInCode("a.ts", 'const a = "\\u0414\\u0435\\u043d";')).toHaveLength(1);
    expect(cyrillicInCode("a.ts", "const b = `x ${1} \\u0414`;")).toHaveLength(1);
    expect(cyrillicInCode("a.tsx", 'const c = <p title={"\\u0414"} />;')).toHaveLength(1);
    // В JSX атрибут в кавички кодовете не се разчитат — на екрана излиза самият „\u0414“, не буква.
    expect(cyrillicInCode("a.tsx", 'const c = <p title="\\u0414" />;')).toHaveLength(0);
    expect(cyrillicInCode("a.ts", 'const d = "\\u00b7";')).toHaveLength(0);
  });

  for (const folder of SCANNED_FOLDERS) {
    it(`src/${folder}`, () => {
      const files = sourceFiles(folder, { includeTests: false });
      expect(files.length).toBeGreaterThan(0);
      const problems = files.flatMap((file) =>
        cyrillicInCode(file, readFileSync(join(SRC, file), "utf8")),
      );
      expect(problems, "Преместете текста в src/i18n/bg/<част>.ts и го четете с t()").toEqual([]);
    });
  }

  for (const file of SCANNED_FILES) {
    it(`src/${file}`, () => {
      expect(cyrillicInCode(file, readFileSync(join(SRC, file), "utf8"))).toEqual([]);
    });
  }
});
