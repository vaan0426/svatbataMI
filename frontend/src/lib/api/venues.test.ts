// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { getBusiness } from "./endpoints";
import {
  confirmMenuAllergens,
  createVenueDish,
  createVenueHall,
  createVenueLayout,
  createVenueMenu,
  createVenueTable,
  deleteVenueDish,
  deleteVenueHall,
  deleteVenueLayout,
  deleteVenueMenu,
  deleteVenueTable,
  getAllergens,
  getVenueFacts,
  getVenueHall,
  getPublicVenueHalls,
  getPublicVenueMenus,
  getPublicVenueTerms,
  getVenueMenu,
  getVenueTerms,
  listVenueHalls,
  listVenueMenus,
  replaceVenueTerms,
  updateVenueDish,
  updateVenueFacts,
  updateVenueHall,
  updateVenueLayout,
  updateVenueMenu,
  updateVenueTable,
} from "./venues";

const TABLE = { label: "1", seats: 10, shape: "round", is_head: false } as const;

beforeEach(() => {
  vi.clearAllMocks();
  client.api.mockResolvedValue({ ok: true, data: null });
});

describe("адресите на залите, подредбите, масите и фактите", () => {
  it.each([
    ["залите", () => listVenueHalls("at", 5), { path: "/api/businesses/5/halls/" }],
    ["една зала", () => getVenueHall("at", 5, 3), { path: "/api/businesses/5/halls/3/" }],
    [
      "нова зала",
      () => createVenueHall("at", 5, { name: "Голяма" }),
      { method: "POST", path: "/api/businesses/5/halls/", body: { name: "Голяма" } },
    ],
    [
      "промяна на зала",
      () => updateVenueHall("at", 5, 3, { min_spend: null }),
      { method: "PATCH", path: "/api/businesses/5/halls/3/", body: { min_spend: null } },
    ],
    ["триене на зала", () => deleteVenueHall("at", 5, 3), { method: "DELETE", path: "/api/businesses/5/halls/3/" }],
    [
      "нова подредба",
      () => createVenueLayout("at", 5, 3, { name: "Кръгли" }),
      { method: "POST", path: "/api/businesses/5/halls/3/layouts/", body: { name: "Кръгли" } },
    ],
    [
      "промяна на подредба",
      () => updateVenueLayout("at", 5, 8, { name: "П" }),
      { method: "PATCH", path: "/api/businesses/5/layouts/8/", body: { name: "П" } },
    ],
    ["триене на подредба", () => deleteVenueLayout("at", 5, 8), { method: "DELETE", path: "/api/businesses/5/layouts/8/" }],
    [
      "нова маса",
      () => createVenueTable("at", 5, 8, TABLE),
      { method: "POST", path: "/api/businesses/5/layouts/8/tables/", body: TABLE },
    ],
    [
      "промяна на маса",
      () => updateVenueTable("at", 5, 21, TABLE),
      { method: "PATCH", path: "/api/businesses/5/tables/21/", body: TABLE },
    ],
    ["триене на маса", () => deleteVenueTable("at", 5, 21), { method: "DELETE", path: "/api/businesses/5/tables/21/" }],
    ["фактите", () => getVenueFacts("at", 5), { path: "/api/businesses/5/venue-facts/" }],
    [
      "градина и паркинг",
      () => updateVenueFacts("at", 5, { has_parking: true }),
      { method: "PATCH", path: "/api/businesses/5/venue-facts/", body: { has_parking: true } },
    ],
  ])("%s", async (_name, call, expected) => {
    await call();
    // С ключа на човека — такъв отговор никога не се пази.
    expect(client.api).toHaveBeenCalledExactlyOnceWith({ token: "at", ...expected });
  });
});

describe("адресите на менютата и ястията", () => {
  const MENU = { name: "М", description: "", price_per_person: "45", is_active: true, variant: "standard" } as const;
  const DISH = { course: "main", name: "Супа", description: "", order: 0, allergens: ["celery"] };

  it.each([
    ["менютата", () => listVenueMenus("at", 5), { path: "/api/businesses/5/menus/" }],
    ["едно меню", () => getVenueMenu("at", 5, 4), { path: "/api/businesses/5/menus/4/" }],
    ["ново меню", () => createVenueMenu("at", 5, MENU), { method: "POST", path: "/api/businesses/5/menus/", body: MENU }],
    [
      "промяна на меню",
      () => updateVenueMenu("at", 5, 4, MENU),
      { method: "PATCH", path: "/api/businesses/5/menus/4/", body: MENU },
    ],
    ["триене на меню", () => deleteVenueMenu("at", 5, 4), { method: "DELETE", path: "/api/businesses/5/menus/4/" }],
    [
      "потвърждаване на алергените",
      () => confirmMenuAllergens("at", 5, 4),
      { method: "POST", path: "/api/businesses/5/menus/4/confirm-allergens/" },
    ],
    [
      "ново ястие",
      () => createVenueDish("at", 5, 4, { ...DISH, course: "main" }),
      { method: "POST", path: "/api/businesses/5/menus/4/items/", body: DISH },
    ],
    [
      "промяна на ястие",
      () => updateVenueDish("at", 5, 9, { ...DISH, course: "main" }),
      { method: "PATCH", path: "/api/businesses/5/items/9/", body: DISH },
    ],
    ["триене на ястие", () => deleteVenueDish("at", 5, 9), { method: "DELETE", path: "/api/businesses/5/items/9/" }],
  ])("%s", async (_name, call, expected) => {
    await call();
    expect(client.api).toHaveBeenCalledExactlyOnceWith({ token: "at", ...expected });
  });

  it("списъкът с алергените е общ: без ключ и се пази като другите постоянни списъци", async () => {
    await getAllergens();
    expect(client.api).toHaveBeenCalledExactlyOnceWith({ path: "/api/allergens/", cache: "static" });
  });
});

describe("адресите на условията и публичното четене", () => {
  const TERMS = {
    own_drinks: "",
    corkage_unit: "",
    corkage_fee: null,
    outside_cake: "",
    outside_catering: "",
    outside_food_fee: null,
    final_count_days: null,
    has_kitchen: null,
  } as const;

  it("условията на собственика: с ключа му; записът е PUT с цялото тяло", async () => {
    await getVenueTerms("at", 5);
    await replaceVenueTerms("at", 5, TERMS);
    expect(client.api.mock.calls).toEqual([
      [{ path: "/api/businesses/5/terms/", token: "at" }],
      [{ method: "PUT", path: "/api/businesses/5/terms/", token: "at", body: TERMS }],
    ]);
  });

  it("условията за всички: без ключ и пазени колкото страницата на фирмата", async () => {
    await getPublicVenueTerms(5);
    expect(client.api).toHaveBeenCalledExactlyOnceWith({
      path: "/api/businesses/5/terms/",
      cache: "listing",
      tags: ["firm-5"],
    });
  });

  it("страницата на фирмата носи същия етикет: записът на ресторанта опреснява и нея", async () => {
    await getBusiness(5);
    expect(client.api).toHaveBeenCalledExactlyOnceWith({ path: "/api/businesses/5/", cache: "listing", tags: ["firm-5"] });
  });

  it("залите за всички: без ключ и никога пазени — спряна отметка не показва стария наем", async () => {
    await getPublicVenueHalls(5);
    expect(client.api).toHaveBeenCalledExactlyOnceWith({ path: "/api/businesses/5/halls/", cache: "none" });
  });

  it("менютата за всички: без ключ и никога пазени — паднало потвърждение не показва стар списък с алергени", async () => {
    await getPublicVenueMenus(5);
    expect(client.api).toHaveBeenCalledExactlyOnceWith({ path: "/api/businesses/5/menus/", cache: "none" });
  });
});
