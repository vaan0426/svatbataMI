import { describe, expect, it } from "vitest";

import { allCategories, CATEGORY_KEYS, categoryLabel, categoryOf } from "./categories";

describe("видовете фирми", () => {
  it("всеки ключ от сървъра има етикет и модул", () => {
    expect(CATEGORY_KEYS).toHaveLength(11);
    for (const category of allCategories()) {
      expect(category.label).not.toBe(`kinds.${category.key}`);
      expect(category.module).toBeTruthy();
    }
  });

  it("връзките с модулите са по спецификацията", () => {
    expect(categoryOf("venue")).toMatchObject({ module: "RES", label: "Ресторанти" });
    expect(categoryOf("music").module).toBe("DJ");
    expect(categoryOf("suit").module).toBe("MAG");
    expect(categoryOf("video").module).toBe("FV");
    expect(categoryOf("invitations").module).toBe("PC");
    expect(categoryOf("agency").module).toBe("AG");
    expect(categoryOf("other").module).toBe("BE");
  });

  it("непознат ключ → „Други“, без грешка", () => {
    expect(categoryOf("spaceship")).toMatchObject({ key: "other", label: "Други" });
    expect(categoryLabel(null)).toBe("Други");
    expect(categoryLabel(undefined)).toBe("Други");
  });
});
