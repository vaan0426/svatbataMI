import { describe, expect, it } from "vitest";

import { getEnv } from "./env";

describe("настройките от средата", () => {
  it("стойности по подразбиране", () => {
    expect(getEnv({})).toEqual({
      apiOrigin: "http://127.0.0.1:8000",
      proxyKey: "",
      siteUrl: "http://localhost:3000",
      siteIndexable: false,
      clientIpHeader: "",
    });
  });

  it("без SITE_URL взема адреса, който Render дава на услугата", () => {
    expect(getEnv({ RENDER_EXTERNAL_URL: "https://site.onrender.com" }).siteUrl).toBe("https://site.onrender.com");
    expect(getEnv({ SITE_URL: "  ", RENDER_EXTERNAL_URL: "https://site.onrender.com/" }).siteUrl).toBe(
      "https://site.onrender.com",
    );
    expect(getEnv({ SITE_URL: "https://example.org", RENDER_EXTERNAL_URL: "https://site.onrender.com" }).siteUrl).toBe(
      "https://example.org",
    );
  });

  it("името на заглавката с адреса на посетителя: с малки букви, странното се отказва", () => {
    expect(getEnv({ CLIENT_IP_HEADER: " CF-Connecting-IP " }).clientIpHeader).toBe("cf-connecting-ip");
    expect(getEnv({ CLIENT_IP_HEADER: "x forwarded" }).clientIpHeader).toBe("");
    expect(getEnv({ CLIENT_IP_HEADER: "a:b" }).clientIpHeader).toBe("");
  });

  it("маха наклонената черта накрая и отказва странни адреси", () => {
    expect(getEnv({ API_ORIGIN: "https://api.example.org/" }).apiOrigin).toBe("https://api.example.org");
    expect(getEnv({ API_ORIGIN: "javascript:alert(1)" }).apiOrigin).toBe("http://127.0.0.1:8000");
  });

  it("само \"true\" позволява търсачките", () => {
    expect(getEnv({ SITE_INDEXABLE: "true" }).siteIndexable).toBe(true);
    expect(getEnv({ SITE_INDEXABLE: "1" }).siteIndexable).toBe(false);
    expect(getEnv({ SITE_INDEXABLE: "TRUE" }).siteIndexable).toBe(false);
  });
});
