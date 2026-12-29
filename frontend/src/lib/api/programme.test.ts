// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { buildUrl } from "./core";
import { getProgrammePrint } from "./programme";

/** Адресът, който стига до сървъра. */
function asked(): string {
  const { path, query, token } = client.api.mock.lastCall![0];
  expect(token).toBe("at");
  return buildUrl("https://api.example.org", path, query);
}

describe("листът за печат на програмата", () => {
  it("за двойката — без „for“; за гостите — точно for=guests, без залепена черта", () => {
    getProgrammePrint("at", 7, "couple");
    expect(asked()).toBe("https://api.example.org/api/weddings/7/programme/print/");
    getProgrammePrint("at", 7, "guests");
    expect(asked()).toBe("https://api.example.org/api/weddings/7/programme/print/?for=guests");
  });
});
