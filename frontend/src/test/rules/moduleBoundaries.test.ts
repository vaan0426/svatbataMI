// @vitest-environment node
// Правило (като backend/apps/core/tests_modules.py): папките в src/modules/ са
// по една на модул; модулите не внасят код един от друг — освен от be и mg.
// Общите части (src/ui, src/lib, src/i18n) не внасят нищо от src/modules.
import { readFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { MODULE_CODES } from "@/lib/modules";

import { SRC, sourceFiles } from "../files";

const SHARED = new Set(["be", "mg"]);
const ALLOWED_FOLDERS = new Set(MODULE_CODES.filter((code) => code !== "FE").map((code) => code.toLowerCase()));

const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

export function importsOf(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(IMPORT)) {
    const spec = match[1] ?? match[2];
    if (spec) out.push(spec);
  }
  return out;
}

/** Модулът (папката в src/modules), към който сочи внасянето; null — не е модул. */
export function moduleOfImport(fromFile: string, spec: string): string | null {
  let target: string | null = null;
  if (spec.startsWith("@/")) target = spec.slice(2);
  else if (spec.startsWith(".")) target = normalize(join(dirname(fromFile), spec)).split(sep).join("/");
  if (!target) return null;
  const match = /^modules\/([^/]+)/.exec(target);
  return match?.[1] ?? null;
}

describe("границите между модулите", () => {
  it("разпознава внасянията", () => {
    expect(importsOf('import { a } from "@/modules/res/x";\nimport type { B } from "../muz/y";')).toEqual([
      "@/modules/res/x",
      "../muz/y",
    ]);
    expect(moduleOfImport("modules/res/a.tsx", "../muz/y")).toBe("muz");
    expect(moduleOfImport("modules/res/a.tsx", "@/modules/be/frame/SiteHeader")).toBe("be");
    expect(moduleOfImport("modules/res/a.tsx", "@/ui")).toBeNull();
  });

  it("папките в src/modules са на модули", () => {
    const folders = new Set(sourceFiles("modules", { includeTests: true }).map((file) => file.split("/")[1] ?? ""));
    const unknown = [...folders].filter((folder) => !ALLOWED_FOLDERS.has(folder));
    expect(unknown, "Папката трябва да е съкращението на модул с малки букви").toEqual([]);
  });

  it("модулите не внасят код един от друг (освен от be и mg)", () => {
    const problems: string[] = [];
    for (const file of sourceFiles("modules", { includeTests: true })) {
      const own = file.split("/")[1];
      for (const spec of importsOf(readFileSync(join(SRC, file), "utf8"))) {
        const other = moduleOfImport(file, spec);
        if (other && other !== own && !SHARED.has(other)) problems.push(`${file} → ${spec}`);
      }
    }
    expect(problems, "Общото между модули отива в src/ui, src/lib, be или mg").toEqual([]);
  });

  it("src/ui, src/lib и src/i18n не внасят от src/modules", () => {
    const problems: string[] = [];
    for (const folder of ["ui", "lib", "i18n"]) {
      for (const file of sourceFiles(folder, { includeTests: true })) {
        for (const spec of importsOf(readFileSync(join(SRC, file), "utf8"))) {
          if (moduleOfImport(file, spec)) problems.push(`${file} → ${spec}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
