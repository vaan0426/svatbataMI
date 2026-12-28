// @vitest-environment node
// Правило: над страница, която вика notFound() или redirect(), няма loading.tsx.
// <Suspense> над нея започва отговора с 200 преди проверката — тогава непозната фирма не
// дава 404, а влязъл човек на /vhod не получава истинско пренасочване (Next 16, loading.md,
// „Status codes“). „Зарежда се“ остава само на търсенето, което няма такива проверки.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SRC } from "../files";

const APP = join(SRC, "app");

describe("зареждане и кодове на отговора", () => {
  it("групата (site) няма общ loading.tsx", () => {
    expect(existsSync(join(APP, "(site)", "loading.tsx"))).toBe(false);
  });

  it("страниците с 404 и с пренасочване нямат loading.tsx над себе си", () => {
    for (const path of [["firmi"], ["firmi", "[id]"], ["vhod"], ["registracia"]]) {
      expect(existsSync(join(APP, "(site)", ...path, "loading.tsx")), path.join("/")).toBe(false);
    }
  });

  it("търсенето пази бързото „Зарежда се“", () => {
    expect(existsSync(join(APP, "(site)", "tarsene", "loading.tsx"))).toBe(true);
  });
});
