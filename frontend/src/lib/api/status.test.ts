// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { getSiteStatus, obtainDemoTokens, obtainDemoVenueTokens } from "./endpoints";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSiteStatus", () => {
  it("пита GET /api/status/ с пазене 60 s (общо за всички, без адреса на посетителя)", async () => {
    client.api.mockResolvedValue({ ok: true, data: { demo: true, demo_venue: true, mail: false } });
    await expect(getSiteStatus()).resolves.toEqual({ demo: true, demo_venue: true, mail: false });
    expect(client.api).toHaveBeenCalledWith({ path: "/api/status/", cache: "listing" });
  });

  it("по-стар сървър без demo_venue (или със странна стойност) → няма пробен ресторант, другото остава", async () => {
    for (const data of [{ demo: true, mail: true }, { demo: true, demo_venue: "yes", mail: true }]) {
      client.api.mockResolvedValue({ ok: true, data });
      await expect(getSiteStatus()).resolves.toEqual({ demo: true, demo_venue: false, mail: true });
    }
  });

  it("сървърът не отговаря → без пробен профил, писмата — включени", async () => {
    client.api.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, demo_venue: false, mail: true });
  });

  it("стар сървър без адреса (404) или странен отговор → същото", async () => {
    client.api.mockResolvedValue({ ok: false, status: 404, detail: "Not found." });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, demo_venue: false, mail: true });
    client.api.mockResolvedValue({ ok: true, data: { demo: "yes", mail: true } });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, demo_venue: false, mail: true });
    client.api.mockResolvedValue({ ok: true, data: "ok" });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, demo_venue: false, mail: true });
  });
});

describe("ключовете на пробните профили", () => {
  it("на двойка — без тяло, както преди; на ресторант — с profile: venue", async () => {
    await obtainDemoTokens();
    expect(client.api).toHaveBeenLastCalledWith({ method: "POST", path: "/api/auth/demo-token/" });
    await obtainDemoVenueTokens();
    expect(client.api).toHaveBeenLastCalledWith({ method: "POST", path: "/api/auth/demo-token/", body: { profile: "venue" } });
  });
});
