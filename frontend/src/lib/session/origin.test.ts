import { describe, expect, it } from "vitest";

import { isSameOrigin, rejectCrossOrigin } from "./origin";

function request(headers: Record<string, string>) {
  return { headers: new Headers(headers) };
}

describe("проверката на Origin", () => {
  it("същият хост — наред", () => {
    expect(isSameOrigin(request({ origin: "https://svatbatami.bg", host: "svatbatami.bg" }))).toBe(true);
    expect(isSameOrigin(request({ origin: "http://localhost:3100", host: "localhost:3100" }))).toBe(true);
  });

  it("чужд хост, липсващ Origin или боклук — отказ", () => {
    expect(isSameOrigin(request({ origin: "https://evil.example", host: "svatbatami.bg" }))).toBe(false);
    expect(isSameOrigin(request({ host: "svatbatami.bg" }))).toBe(false);
    expect(isSameOrigin(request({ origin: "null", host: "svatbatami.bg" }))).toBe(false);
    expect(isSameOrigin(request({ origin: "https://svatbatami.bg.evil.example", host: "svatbatami.bg" }))).toBe(false);
  });

  it("rejectCrossOrigin дава 403", () => {
    expect(rejectCrossOrigin(request({ origin: "https://evil.example", host: "a.bg" }))?.status).toBe(403);
    expect(rejectCrossOrigin(request({ origin: "https://a.bg", host: "a.bg" }))).toBeNull();
  });
});
