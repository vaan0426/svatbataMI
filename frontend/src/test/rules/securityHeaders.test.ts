// @vitest-environment node
// Правило: всяка страница носи заглавките за защита от next.config.ts.
import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";

describe("заглавките за защита", () => {
  it("за всеки адрес: без чужда рамка, без гадаене на вида, кратък Referer", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const all = rules.find((rule) => rule.source === "/:path*");
    expect(all).toBeDefined();
    const headers = Object.fromEntries((all?.headers ?? []).map((header) => [header.key, header.value]));
    expect(headers).toEqual({
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
  });
});
