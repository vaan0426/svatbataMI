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

describe("kindsFrom", () => {
  it("нашите етикети по реда на сървъра, непознатите стават „Други“ веднъж", () => {
    const kinds = kindsFrom([
      { value: "photo", label: "Photographer" },
      { value: "venue", label: "Restaurant / venue" },
      { value: "boats", label: "Boats" },
      { value: "other", label: "Other" },
    ]);
    expect(kinds.map((k) => k.key)).toEqual(["photo", "venue", "other"]);
    expect(kinds[0]).toMatchObject({ label: "Фотографи", module: "FV" });
  });
  it("без отговор от сървъра — всичките 11 вида", () => {
    expect(kindsFrom(null)).toHaveLength(11);
    expect(kindsFrom([])).toHaveLength(11);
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
