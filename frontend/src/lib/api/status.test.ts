// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { getSiteStatus } from "./endpoints";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSiteStatus", () => {
  it("пита GET /api/status/ с пазене 60 s (общо за всички, без адреса на посетителя)", async () => {
    client.api.mockResolvedValue({ ok: true, data: { demo: true, mail: false } });
    await expect(getSiteStatus()).resolves.toEqual({ demo: true, mail: false });
    expect(client.api).toHaveBeenCalledWith({ path: "/api/status/", cache: "listing" });
  });

  it("сървърът не отговаря → без пробен профил, писмата — включени", async () => {
    client.api.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, mail: true });
  });

  it("стар сървър без адреса (404) или странен отговор → същото", async () => {
    client.api.mockResolvedValue({ ok: false, status: 404, detail: "Not found." });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, mail: true });
    client.api.mockResolvedValue({ ok: true, data: { demo: "yes", mail: true } });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, mail: true });
    client.api.mockResolvedValue({ ok: true, data: "ok" });
    await expect(getSiteStatus()).resolves.toEqual({ demo: false, mail: true });
  });
});
