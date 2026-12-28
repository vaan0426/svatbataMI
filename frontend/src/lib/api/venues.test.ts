// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import {
  createVenueHall,
  createVenueLayout,
  createVenueTable,
  deleteVenueHall,
  deleteVenueLayout,
  deleteVenueTable,
  getVenueFacts,
  getVenueHall,
  listVenueHalls,
  updateVenueFacts,
  updateVenueHall,
  updateVenueLayout,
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
