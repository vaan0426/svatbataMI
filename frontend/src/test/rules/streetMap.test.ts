// @vitest-environment node
// Правило: картата е единственото нещо, което браузърът тегли отвън. Библиотеката ѝ се внася
// само от be/map/maplibre.ts, а той се отваря само с import() от useStreetMap — страница без
// карта не тегли нищо от нея. Адресът на доставчика стои само в настройките, кредитът не се
// сгъва и движенията на камерата уважават „по-малко движение“.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { SRC, sourceFiles } from "../files";

// Бавна проба: чете много файлове и при натоварен компютър минава над 5 секунди. Само за този файл.
vi.setConfig({ testTimeout: 30_000 });

const read = (file: string) => readFileSync(join(SRC, file), "utf8");
const FILES = sourceFiles("").filter((file) => !file.startsWith("test/"));
const filesWith = (pattern: RegExp) => FILES.filter((file) => pattern.test(read(file)));

const DOOR = "modules/be/map/maplibre.ts";

describe("вратата към библиотеката на картата", () => {
  it("само тя я внася, заедно със стиловете ѝ", () => {
    expect(filesWith(/["']maplibre-gl(\/[^"']*)?["']/)).toEqual([DOOR]);
    expect(read(DOOR)).toContain('import "maplibre-gl/dist/maplibre-gl.css"');
  });

  it("отваря се само с import() от useStreetMap; другаде — само за типовете", () => {
    const value = /(?<!typeof )\bimport\(\s*["'][^"']*\/maplibre["']|^import (?!type )[^;]*["'][^"']*\/maplibre["']/m;
    expect(filesWith(value)).toEqual(["modules/be/map/useStreetMap.ts"]);
    expect(read("modules/be/map/useStreetMap.ts")).toContain('await import("./maplibre")');
    expect(read("modules/be/map/useStreetMap.ts")).not.toMatch(/^import (?!type )[^;]*\/maplibre["']/m);
  });

  it("адресът на доставчика е написан само в настройките", () => {
    expect(filesWith(/openfreemap/i)).toEqual(["lib/env.ts"]);
  });

  it("кредитът не се сгъва и движенията не са „задължителни“", () => {
    expect(filesWith(/compact:\s*true/)).toEqual([]);
    expect(read("modules/be/map/useStreetMap.ts")).toContain("compact: false");
    expect(filesWith(/essential\s*:/)).toEqual([]);
  });

  it("карта се прави само там, където движенията ѝ питат и за „Спрете движението“", () => {
    expect(filesWith(/new\s+(?:library\.)?Map\(\{/)).toEqual(["modules/be/map/useStreetMap.ts"]);
    const stage = read("modules/be/map/useStreetMap.ts");
    expect(stage).toContain("holdStill(map);");
    for (const entry of ["map.easeTo = ", "map.flyTo = ", "motionStopped()", 'attributeFilter: ["data-motion"]']) {
      expect(stage, entry).toContain(entry);
    }
  });
});
