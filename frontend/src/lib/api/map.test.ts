// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { getMapPoints } from "./map";

beforeEach(() => {
  client.api.mockReset().mockResolvedValue({ ok: true, data: null });
});

describe("адресът на точките за картата", () => {
  it("без филтри — всички; с филтри — те отиват към сървъра; отговорът е общ и се пази, без ключ", async () => {
    await getMapPoints();
    expect(client.api).toHaveBeenLastCalledWith({ path: "/api/businesses/map/", query: {}, cache: "listing" });
    await getMapPoints({ city: "sofia", category: "venue", seats: "100", garden: "1" });
    expect(client.api).toHaveBeenLastCalledWith({
      path: "/api/businesses/map/",
      query: { city: "sofia", category: "venue", seats: "100", garden: "1" },
      cache: "listing",
    });
    expect(client.api.mock.lastCall?.[0]).not.toHaveProperty("token");
    const fromScreen = { city: "varna", category: null, q: null, free_on: null, page: 3, view: "karta" };
    await getMapPoints(fromScreen);
    const { query } = client.api.mock.lastCall![0] as { query: Record<string, unknown> };
    expect(query).not.toHaveProperty("page");
    expect(query).not.toHaveProperty("view");
    expect(query.city).toBe("varna");
    await getMapPoints({ city: "varna", visiting: "1" });
    expect(client.api).toHaveBeenLastCalledWith(expect.objectContaining({ query: { city: "varna", visiting: "1" } }));
  });
});
