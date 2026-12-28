import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SRC } from "@/test/files";

import { allCategories, CATEGORY_KEYS, CATEGORY_MODULE, categoryLabel, categoryOf, openCategories } from "./categories";

describe("видовете фирми", () => {
  it("всеки ключ от сървъра има етикет и модул", () => {
    expect(CATEGORY_KEYS).toHaveLength(24);
    for (const category of allCategories()) {
      expect(category.label).not.toBe(`kinds.${category.key}`);
      expect(category.module).toBeTruthy();
    }
  });

  it("връзките с модулите са по спецификацията", () => {
    expect(categoryOf("venue")).toMatchObject({ module: "RES", label: "Ресторанти" });
    expect(categoryOf("dj").module).toBe("MUZ");
    expect(categoryOf("suit").module).toBe("MAG");
    expect(categoryOf("video").module).toBe("FV");
    expect(categoryOf("invitations").module).toBe("PC");
    expect(categoryOf("agency").module).toBe("AG");
    expect(categoryOf("other").module).toBe("BE");
  });

  it("новите видове: етикет и модул", () => {
    const expected = {
      dj: ["MUZ", "Диджеи"],
      singer: ["MUZ", "Певци и певици"],
      orchestra: ["MUZ", "Оркестри"],
      singer_orchestra: ["MUZ", "Певица с оркестър"],
      host: ["MUZ", "Водещи"],
      makeup_hair: ["MAG", "Грим и прическа"],
      manicure: ["MAG", "Маникюр"],
      flowers: ["PC", "Цветя"],
      catering: ["KET", "Кетъринг"],
      cake: ["KET", "Торти и сладкиши"],
      transport: ["BE", "Превоз"],
      winery: ["AP", "Винарни"],
      drinks_trade: ["AP", "Борси за напитки"],
      pyro: ["AP", "Пиро ефекти"],
    };
    for (const [key, [module, label]] of Object.entries(expected)) {
      expect(categoryOf(key), key).toEqual({ key, module, label });
    }
  });

  it("ключовете, редът им и модулите са същите като на сървъра", () => {
    const source = readFileSync(join(SRC, "..", "..", "backend", "apps", "directory", "modules.py"), "utf-8");
    const onServer = [...source.matchAll(/^ {8}"([a-z_]+)": "([A-Z]+)",$/gm)].map((found) => [found[1], found[2]]);
    expect(onServer).toEqual(CATEGORY_KEYS.map((key) => [key, CATEGORY_MODULE[key]]));
  });

  it("без отговор от сървъра затворените по начало видове не се показват", () => {
    const keys = openCategories().map((category) => category.key);
    expect(keys).toHaveLength(21);
    for (const closed of ["winery", "drinks_trade", "pyro"]) expect(keys).not.toContain(closed);
  });

  it("непознат ключ → „Други“, без грешка", () => {
    expect(categoryOf("spaceship")).toMatchObject({ key: "other", label: "Други" });
    expect(categoryLabel(null)).toBe("Други");
    expect(categoryLabel(undefined)).toBe("Други");
  });
});
