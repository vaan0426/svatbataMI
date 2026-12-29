// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { fileFirmReport, lettersAreSent } from "./reports";

beforeEach(() => vi.clearAllMocks());

describe("сигналите", () => {
  it("праща само фирмата, вида и текста — никаква лична връзка на покана и никакъв имейл", async () => {
    client.api.mockResolvedValue({ ok: true, data: {} });
    await fileFirmReport("at", { firm: 12, kind: "rights", text: "Чужда снимка." });
    expect(client.api).toHaveBeenCalledWith({
      method: "POST",
      path: "/api/reports/",
      token: "at",
      body: { target_type: "business", target_id: 12, kind: "rights", text: "Чужда снимка." },
    });
  });

  it("писмо се обещава само при изрично mail: true", async () => {
    client.api.mockResolvedValue({ ok: true, data: { demo: true, mail: true } });
    expect(await lettersAreSent()).toBe(true);
    for (const answer of [
      { ok: true, data: { mail: false } },
      { ok: true, data: {} },
      { ok: true, data: null },
      { ok: false, status: 0 },
    ]) {
      client.api.mockResolvedValue(answer);
      expect(await lettersAreSent()).toBe(false);
    }
  });
});
