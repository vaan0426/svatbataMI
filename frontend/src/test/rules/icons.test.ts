// @vitest-environment node
// Правило: един вид — една икона навсякъде. Посетителите виждат само меките икони „Линия с
// цвят“ (KindIcon, IconPad, Icon). Плътните квадратни знаци на дванайсетте модула са картата на
// модулите за собственика и стоят само на /vizia.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SRC, sourceFiles } from "../files";

/** Къде знакът на модул е позволен и защо. */
const MODULE_SIGNS: Record<string, string> = {
  "modules/be/look/LookScreen.tsx": "/vizia — картата на модулите за собственика",
  "ui/ModuleSign.tsx": "самият знак",
  "ui/ModuleIcon.tsx": "рисунката в знака",
  "ui/index.ts": "общият списък на частите",
};

describe("иконите", () => {
  it("плътният знак на модул е само на /vizia", () => {
    const found = sourceFiles("").filter((file) => /\bModule(?:Sign|Icon)\b/.test(readFileSync(join(SRC, file), "utf8")));
    expect(found, "На екран за посетители ползвай KindIcon или IconPad").toEqual(Object.keys(MODULE_SIGNS).sort());
  });
});
