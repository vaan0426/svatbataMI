// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { agreeWithFirm, agreeWithOutsideFirm, getTaskSummary, getTrackState, startTrack } from "./tasks";

// Отговор на сървър отпреди `can_start` и `common_opens_at`.
const OLD = {
  my_track: null,
  default_private: null,
  two_logins: true,
  common_opened_at: null,
  tracks: [{ track: "bride", ready_at: null, mine: false }],
};

beforeEach(() => vi.clearAllMocks());

describe("личните списъци и по-стар сървър", () => {
  it.each([
    ["състоянието", () => getTrackState("at", 7)],
    ["отговорът на пускането", () => startTrack("at", 7, "bride", { default_private: false })],
  ])("%s без новите полета: null, не „няма нито един“", async (_name, call) => {
    client.api.mockResolvedValue({ ok: true, data: OLD });
    expect(await call()).toEqual({ ok: true, data: { ...OLD, can_start: null, common_opens_at: null } });
  });

  it("новите полета минават, както са дадени", async () => {
    const data = { ...OLD, can_start: [], common_opens_at: "2027-01-05T10:00:00Z" };
    client.api.mockResolvedValue({ ok: true, data });
    expect(await getTrackState("at", 7)).toEqual({ ok: true, data });
  });

  it("отказът минава непроменен", async () => {
    client.api.mockResolvedValue({ ok: false, status: 404, code: "not_found" });
    expect(await getTrackState("at", 7)).toEqual({ ok: false, status: 404, code: "not_found" });
  });
});

describe("фирмата за задача и обобщението", () => {
  it("адресите и телата, винаги с ключа на човека и без пазене", async () => {
    client.api.mockResolvedValue({ ok: true, data: {} });
    await agreeWithFirm("at", 7, 21, 31, { agreed: "1200" });
    const outside = { name: "Чичо Петър", city: "Враца", phone: "", website: "", note: "" };
    await agreeWithOutsideFirm("at", 7, 21, outside);
    await getTaskSummary("at", 7);
    expect(client.api.mock.calls.map(([request]) => request)).toEqual([
      { method: "POST", path: "/api/weddings/7/tasks/21/agreed/", token: "at", body: { business: 31, agreed: "1200" } },
      { method: "POST", path: "/api/weddings/7/tasks/21/outside-firm/", token: "at", body: outside },
      { path: "/api/weddings/7/home/", token: "at" },
    ]);
  });
});
