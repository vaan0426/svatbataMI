// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { listCoupleDeals } from "./deals";

const page = (ids: number[], next: string | null) => ({
  ok: true,
  data: { count: 3, next, previous: null, results: ids.map((id) => ({ id })) },
});

beforeEach(() => vi.clearAllMocks());

describe("сделките на двойката", () => {
  it("всичките страници в реда на сървъра — и сделка от следващата страница се вижда", async () => {
    client.api.mockResolvedValueOnce(page([1, 2], "?page=2")).mockResolvedValueOnce(page([3], null));
    expect(await listCoupleDeals("at", 4)).toEqual({ ok: true, data: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    expect(client.api.mock.calls.map(([request]) => request)).toEqual([
      { path: "/api/weddings/4/deals/", query: undefined, token: "at" },
      { path: "/api/weddings/4/deals/", query: { page: 2 }, token: "at" },
    ]);
  });

  it("неуспешна страница е неуспех, не половин списък", async () => {
    client.api.mockResolvedValueOnce(page([1], "?page=2")).mockResolvedValueOnce({ ok: false, status: 500 });
    expect(await listCoupleDeals("at", 4)).toEqual({ ok: false, status: 500 });
  });
});
