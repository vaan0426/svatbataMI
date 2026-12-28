// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { City } from "@/lib/api/types";

import { cityName, cleanFilters, formatKm, hasAnyFilter, inCity, kindsFrom, searchTitle } from "./filters";

const city = (slug: string, name: string, business_count = 0): City => ({
  slug,
  name,
  name_en: slug,
  country: "BG",
  latitude: 0,
  longitude: 0,
  business_count,
});

describe("inCity", () => {
  it("„във“ пред „в“ и „ф“, иначе „в“", () => {
    expect(inCity("Ресторанти", "Варна")).toBe("Ресторанти във Варна");
    expect(inCity("Фирми", "Велико Търново")).toBe("Фирми във Велико Търново");
    expect(inCity("Фирми", "Филипово")).toBe("Фирми във Филипово");
    expect(inCity("Фирми", "София")).toBe("Фирми в София");
    expect(inCity("Фирми", "Бургас")).toBe("Фирми в Бургас");
  });
});

describe("cleanFilters", () => {
  it("пази валидните филтри", () => {
    const out = cleanFilters({ city: "sofia", category: "venue", q: "Липите", free_on: "2027-06-14", page: 3 }, ["sofia"]);
    expect(out.ignored).toBe(false);
    expect(out.filters).toEqual({ city: "sofia", category: "venue", q: "Липите", free_on: "2027-06-14", page: 3 });
  });

  it("маха непознат вид, невалидна дата и непознат град и го казва", () => {
    const out = cleanFilters({ city: "atlantis", category: "boats", free_on: "2027-02-30", page: 1 }, ["sofia"]);
    expect(out.ignored).toBe(true);
    expect(out.filters).toMatchObject({ city: null, category: null, free_on: null, page: 1 });
  });

  it("затворен вид се маха като непознат; без списък с отворените остава", () => {
    const out = cleanFilters({ category: "winery" }, null, ["venue", "photo"]);
    expect(out.ignored).toBe(true);
    expect(out.filters.category).toBeNull();
    expect(cleanFilters({ category: "photo" }, null, ["venue", "photo"]).filters.category).toBe("photo");
    expect(cleanFilters({ category: "winery" }, null).filters.category).toBe("winery");
  });

  it("стара връзка с category=music значи dj — тихо, и без, и със списък с отворените", () => {
    for (const openKinds of [null, ["venue", "dj"]]) {
      const out = cleanFilters({ category: "music" }, null, openKinds);
      expect(out.filters.category).toBe("dj");
      expect(out.ignored).toBe(false);
    }
    expect(searchTitle(cleanFilters({ category: "music" }, null).filters.category, null)).toBe("Диджеи");
  });

  it("ако диджеите са затворени, и старата връзка се маха", () => {
    const out = cleanFilters({ category: "music" }, null, ["venue"]);
    expect(out.filters.category).toBeNull();
    expect(out.ignored).toBe(true);
  });

  it("без списък с градове градът остава (сървърът сам дава празен резултат)", () => {
    expect(cleanFilters({ city: "atlantis" }, null).filters.city).toBe("atlantis");
  });

  it("реже името до 80 знака и поправя страницата", () => {
    const out = cleanFilters({ q: "а".repeat(100), page: 0 }, null);
    expect(out.filters.q).toHaveLength(80);
    expect(out.filters.page).toBe(1);
    expect(out.ignored).toBe(false);
  });
});

describe("hasAnyFilter", () => {
  it("страницата не е филтър", () => {
    expect(hasAnyFilter({ page: 4 })).toBe(false);
    expect(hasAnyFilter({ free_on: "2027-06-14" })).toBe(true);
  });
});

describe("searchTitle и cityName", () => {
  const cities = [city("sofia", "София"), city("varna", "Варна")];
  it("сглобява заглавието от вида и града", () => {
    expect(searchTitle("venue", cityName(cities, "varna"))).toBe("Ресторанти във Варна");
    expect(searchTitle("photo", null)).toBe("Фотографи");
    expect(searchTitle(null, cityName(cities, "sofia"))).toBe("Фирми в София");
    expect(searchTitle(null, null)).toBe("Търсене на фирми");
    expect(searchTitle("boats", null)).toBe("Търсене на фирми");
  });
  it("непознат slug или липсващ списък → null", () => {
    expect(cityName(cities, "ruse")).toBeNull();
    expect(cityName(null, "sofia")).toBeNull();
  });
});

const option = (value: string, module: string, is_open = true) => ({ value, key: value, label: value, module, is_open });

describe("kindsFrom", () => {
  it("нашите етикети по реда на сървъра, непознатите стават „Други“ веднъж", () => {
    const kinds = kindsFrom([
      option("photo", "FV"),
      option("venue", "RES"),
      option("boats", "MUZ"),
      option("other", "BE"),
    ]);
    expect(kinds.map((k) => k.key)).toEqual(["photo", "venue", "other"]);
    expect(kinds[0]).toMatchObject({ label: "Фотографи", module: "FV" });
    // Непознатият вид не носи своя модул на „Други“.
    expect(kinds[2]).toMatchObject({ label: "Други", module: "BE" });
  });
  it("затворените видове ги няма", () => {
    const kinds = kindsFrom([option("venue", "RES"), option("winery", "AP", false), option("photo", "FV", false)]);
    expect(kinds.map((k) => k.key)).toEqual(["venue"]);
    expect(kindsFrom([option("pyro", "AP", false)])).toEqual([]);
  });
  it("модулът е този от сървъра", () => {
    expect(kindsFrom([option("transport", "PC")])[0]?.module).toBe("PC");
    expect(kindsFrom([option("transport", "???")])[0]?.module).toBe("BE");
  });
  it("без отговор от сървъра — 21-те вида, отворени по начало", () => {
    expect(kindsFrom(null)).toHaveLength(21);
    expect(kindsFrom([])).toHaveLength(21);
  });
});

describe("formatKm", () => {
  it("десетична запетая; празно и отрицателно → null", () => {
    expect(formatKm(2.3)).toBe("2,3");
    expect(formatKm(12)).toBe("12,0");
    expect(formatKm(null)).toBeNull();
    expect(formatKm(-1)).toBeNull();
    expect(formatKm(Number.NaN)).toBeNull();
  });
});
