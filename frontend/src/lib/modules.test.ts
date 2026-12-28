// Пробата, която пази знаците на модулите еднакви навсякъде: цветовете и имената на
// цветовете — с backend/config/modules.py; иконите — с docs/moduli-ikoni/<код>.svg.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { dictionary } from "@/i18n";

import { ICON_SVG_ATTRS, MODULE_ICONS, type IconNode } from "./moduleIcons";
import { INK, MODULE_CODES, MODULES, moduleName, WHITE } from "./modules";

const REPO = join(__dirname, "..", "..", "..");

interface PyModule {
  code: string;
  color: string;
  colorName: string;
}

/** Чете модулите от modules.py: code, color и color_name на всеки Module(...). */
function readPythonModules(): PyModule[] {
  const text = readFileSync(join(REPO, "backend", "config", "modules.py"), "utf8");
  const out: PyModule[] = [];
  const blocks = text.split(/\n\s*Module\(\n/).slice(1);
  for (const block of blocks) {
    const code = /code="([A-Z]+)"/.exec(block)?.[1];
    const color = /color="(#[0-9A-Fa-f]{6})"/.exec(block)?.[1];
    const colorName = /color_name="([^"]+)"/.exec(block)?.[1];
    if (code && color && colorName) out.push({ code, color, colorName });
  }
  return out;
}

function attrsOf(element: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const attr of Array.from(element.attributes)) out[attr.name] = attr.value;
  return out;
}

function treeOf(element: Element): IconNode[] {
  return Array.from(element.children).map((child) => {
    const node: IconNode = { tag: child.tagName as IconNode["tag"], attrs: attrsOf(child) };
    const children = treeOf(child);
    return children.length > 0 ? { ...node, children } : node;
  });
}

function normalize(nodes: readonly IconNode[]): unknown {
  return nodes.map((node) => ({
    tag: node.tag,
    attrs: Object.fromEntries(Object.entries(node.attrs).sort(([a], [b]) => a.localeCompare(b))),
    children: node.children ? normalize(node.children) : [],
  }));
}

describe("модулите на сайта = backend/config/modules.py", () => {
  const python = readPythonModules();

  it("същите дванайсет модула в същия ред", () => {
    expect(python.map((entry) => entry.code)).toEqual([...MODULE_CODES]);
  });

  it("същите цветове и имена на цветовете", () => {
    for (const entry of python) {
      const code = entry.code as (typeof MODULE_CODES)[number];
      expect(MODULES[code].color.toUpperCase(), code).toBe(entry.color.toUpperCase());
      expect(dictionary.modules.colorNames[code], code).toBe(entry.colorName);
    }
  });

  it("бялото (CER) е с тъмни букви и рамка, другите — с бели", () => {
    for (const code of MODULE_CODES) {
      const info = MODULES[code];
      const white = info.color.toUpperCase() === WHITE;
      expect(info.onColor).toBe(white ? INK : WHITE);
      expect(info.bordered).toBe(white);
    }
  });

  it("никои два модула нямат един и същ цвят", () => {
    const colors = MODULE_CODES.map((code) => MODULES[code].color.toUpperCase());
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("FE и BE нямат име на сайта; другите имат", () => {
    expect(moduleName("FE")).toBeNull();
    expect(moduleName("BE")).toBeNull();
    expect(moduleName("RES")).toBe(dictionary.modules.names.RES);
  });
});

describe("иконите = docs/moduli-ikoni/*.svg", () => {
  for (const code of MODULE_CODES) {
    it(code, () => {
      const file = readFileSync(join(REPO, "docs", "moduli-ikoni", `${code.toLowerCase()}.svg`), "utf8");
      const svg = new DOMParser().parseFromString(file, "image/svg+xml").documentElement;
      expect(svg.tagName).toBe("svg");
      const root = attrsOf(svg);
      for (const [name, value] of Object.entries(ICON_SVG_ATTRS)) expect(root[name], `${code} ${name}`).toBe(value);
      // Цветът на файла е цветът на модула (бялото CER е нарисувано с тъмния цвят).
      const expected = MODULES[code].bordered ? INK : MODULES[code].color;
      expect(root.color?.toUpperCase(), `${code} color`).toBe(expected.toUpperCase());
      expect(normalize(MODULE_ICONS[code])).toEqual(normalize(treeOf(svg)));
    });
  }

  it("никои две икони не са еднакви", () => {
    const shapes = MODULE_CODES.map((code) => JSON.stringify(normalize(MODULE_ICONS[code])));
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});
