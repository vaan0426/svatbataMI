import { beforeEach, describe, expect, it, vi } from "vitest";

import { toFailure } from "@/lib/api/core";

const api = vi.hoisted(() => ({ getBusiness: vi.fn(), getPublicVenueMenus: vi.fn() }));
vi.mock("@/lib/api", () => api);

import { menusBelow, repeatedPackageIds } from "./menusBelow";

const PACKAGES = [
  { id: 1, name: "Меню „Класика“", price: "45.00" },
  { id: 2, name: "Меню „Празник“", price: "60.00" },
  { id: 3, name: "Наем на зала", price: "500.00" },
];
const MENUS = [
  { name: "Меню „Класика“", price_per_person: "45.00" },
  { name: " Меню „Празник“ ", price_per_person: "60" },
];

function firm(extra: Record<string, unknown> = {}) {
  api.getBusiness.mockResolvedValue({ ok: true, data: { id: 5, category: "venue", packages: PACKAGES, ...extra } });
}

beforeEach(() => {
  vi.clearAllMocks();
  firm();
  api.getPublicVenueMenus.mockResolvedValue({ ok: true, data: MENUS });
});

describe("repeatedPackageIds", () => {
  it("същото име и същата цена", () => {
    expect(repeatedPackageIds(PACKAGES, MENUS)).toEqual([1, 2]);
  });

  it.each([
    ["друга цена", [{ name: "Меню „Класика“", price_per_person: "46.00" }]],
    ["друго име", [{ name: "Меню „Класика“ плюс", price_per_person: "45.00" }]],
    ["няма менюта", []],
  ])("%s: пакетът остава", (_name, menus) => {
    expect(repeatedPackageIds(PACKAGES, menus)).toEqual([]);
  });
});

describe("repeatedPackageIds и услуга „при запитване“", () => {
  it("не повтаря меню, дори то да е безплатно", () => {
    const packages = [{ id: 9, name: "Меню „Класика“", price: null }];
    expect(repeatedPackageIds(packages, [{ name: "Меню „Класика“", price_per_person: "0.00" }])).toEqual([]);
  });
});

describe("menusBelow", () => {
  it("ресторант с менюта: номерата на повторените пакети, по публичните менюта", async () => {
    await expect(menusBelow("5")).resolves.toEqual({ repeatedPackageIds: [1, 2] });
    expect(api.getPublicVenueMenus).toHaveBeenCalledWith(5);
  });

  it("ресторант с менюта, но без повторения: пак казва, че има менюта отдолу", async () => {
    firm({ packages: [] });
    await expect(menusBelow("5")).resolves.toEqual({ repeatedPackageIds: [] });
  });

  it.each([
    ["ресторант без менюта", () => api.getPublicVenueMenus.mockResolvedValue({ ok: true, data: [] })],
    ["менютата не се заредиха", () => api.getPublicVenueMenus.mockResolvedValue(toFailure(500, {}))],
  ])("%s: null — пакетите се показват както са", async (_name, prepare) => {
    prepare();
    await expect(menusBelow("5")).resolves.toBeNull();
  });

  it.each([
    ["друг вид фирма", () => firm({ category: "photo" }), "5"],
    ["непозната фирма", () => api.getBusiness.mockResolvedValue(toFailure(404, {})), "5"],
    ["боклук в адреса", () => undefined, "abc"],
  ])("%s: null и без заявка за менюта", async (_name, prepare, rawId) => {
    prepare();
    await expect(menusBelow(rawId)).resolves.toBeNull();
    expect(api.getPublicVenueMenus).not.toHaveBeenCalled();
  });
});
