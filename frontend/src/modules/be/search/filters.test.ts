// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { City } from "@/lib/api/types";

import { parseSearchFilters, searchHref } from "@/lib/routes";

import {
  cityName,
  cleanFilters,
  formatKm,
  hasAnyFilter,
  hasVenueFilter,
  inCity,
  kindsFrom,
  MAX_PRICE_TO,
  MAX_SEATS,
  searchTitle,
} from "./filters";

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

describe("филтрите за ресторанти", () => {
  const venue = (extra: Record<string, string>) => cleanFilters({ category: "venue", ...extra }, null);

  it("четат се от адреса и остават при вид „Ресторанти“", () => {
    const raw = parseSearchFilters({ category: "venue", seats: " 150 ", price_to: "60", garden: "1", parking: "1" });
    const out = cleanFilters(raw, null);
    expect(out.ignored).toBe(false);
    expect(out.invalid).toEqual({});
    expect(out.filters).toMatchObject({ seats: "150", price_to: "60", garden: "1", parking: "1" });
  });

  it("адресът ги носи след общите, и на следващите страници", () => {
    const { filters } = venue({ seats: "0150", price_to: "60", garden: "1", parking: "1" });
    expect(searchHref({ ...filters, page: 2 })).toBe(
      "/tarsene?category=venue&seats=150&price_to=60&garden=1&parking=1&page=2",
    );
  });

  it("при друг вид или без вид отпадат — тихо — и не са в адреса", () => {
    for (const category of ["photo", null]) {
      const out = cleanFilters({ category, seats: "150", price_to: "abc", garden: "1", parking: "1" }, null);
      expect(out.ignored).toBe(false);
      expect(out.invalid).toEqual({});
      expect(hasVenueFilter(out.filters)).toBe(false);
      expect(searchHref(out.filters)).toBe(category ? "/tarsene?category=photo" : "/tarsene");
    }
  });

  it("затворен вид „Ресторанти“ ги маха заедно с вида", () => {
    const out = cleanFilters({ category: "venue", seats: "150" }, null, ["photo"]);
    expect(out.filters.category).toBeNull();
    expect(out.filters.seats).toBeUndefined();
  });

  it("само цели положителни числа до границите на сървъра", () => {
    for (const wrong of ["0", "-5", "1.5", "1,5", "abc", "1e3", String(MAX_SEATS + 1)]) {
      const out = venue({ seats: wrong });
      expect(out.filters.seats, wrong).toBeUndefined();
      expect(out.invalid.seats, wrong).toBe(wrong);
      // Обяснено е под полето — горната бележка за непознати филтри не е за него.
      expect(out.ignored, wrong).toBe(false);
    }
    expect(venue({ seats: String(MAX_SEATS) }).filters.seats).toBe("100000");
    expect(venue({ price_to: String(MAX_PRICE_TO) }).filters.price_to).toBe("9999999999");
    expect(venue({ price_to: String(MAX_PRICE_TO + 1) }).invalid.price_to).toBe("10000000000");
    expect(venue({ price_to: "0" }).invalid.price_to).toBe("0");
  });

  it("празни места между цифрите не пречат: „1 000“ е 1000", () => {
    for (const spaced of ["1 000", "1\u00a0000", "1\u202f000"]) {
      const out = venue({ seats: spaced, price_to: spaced });
      expect(out.invalid, spaced).toEqual({});
      expect(out.filters, spaced).toMatchObject({ seats: "1000", price_to: "1000" });
    }
    expect(venue({ seats: "100 000" }).filters.seats).toBe(String(MAX_SEATS));
    expect(venue({ seats: "100 001" }).invalid.seats).toBe("100 001");
  });

  it("градина и паркинг: само „1“; „0“ е без значение; друго се маха и се казва", () => {
    expect(venue({ garden: "0", parking: "0" })).toMatchObject({ ignored: false });
    expect(venue({ garden: "0" }).filters.garden).toBeUndefined();
    const out = venue({ garden: "yes" });
    expect(out.filters.garden).toBeUndefined();
    expect(out.ignored).toBe(true);
  });

  it("всеки от тях се брои за филтър", () => {
    expect(hasAnyFilter({ seats: "10" })).toBe(true);
    expect(hasVenueFilter({ category: "venue" })).toBe(false);
    expect(hasVenueFilter({ parking: "1" })).toBe(true);
  });
});
