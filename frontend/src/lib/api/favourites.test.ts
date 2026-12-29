// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { buildUrl, type ApiRequest } from "./core";
import { removeFavourite } from "./favourites";

/** Адресът, който наистина тръгва към сървъра. */
const sent = () => {
  const { method, path, query } = client.api.mock.lastCall![0] as ApiRequest;
  return `${method} ${buildUrl("http://s", path, query)}`;
};

describe("removeFavourite", () => {
  it("с потвърждение — обикновено триене; без него сървърът пази реда с бележка", async () => {
    await removeFavourite("token", 4, 31);
    expect(sent()).toBe("DELETE http://s/api/weddings/4/favourites/31/");
    await removeFavourite("token", 4, 31, { onlyWithoutNote: true });
    expect(sent()).toBe("DELETE http://s/api/weddings/4/favourites/31/?without_note=1");
  });
});
