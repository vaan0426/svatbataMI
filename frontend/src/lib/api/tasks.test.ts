// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { getTrackState, startTrack } from "./tasks";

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
