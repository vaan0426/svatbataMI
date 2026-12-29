// Бутонът „Спрете движението“ действа само ако основната рамка прочете бисквитката и сложи
// признака на <html>: без него правилото в globals.css няма за какво да се хване.
import { beforeEach, describe, expect, it, vi } from "vitest";

const next = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => next);
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font" });
  return { Manrope: font, Marck_Script: font, Playfair_Display: font };
});

import RootLayout from "./layout";

/** Признакът на <html> при дадени бисквитки на заявката. */
async function dataMotion(cookies: Record<string, string>) {
  next.cookies.mockResolvedValue({
    get: (name: string) => (name in cookies ? { name, value: cookies[name] } : undefined),
  });
  const html = await RootLayout({ children: null, params: Promise.resolve({}) });
  expect(html.type).toBe("html");
  return (html.props as { "data-motion"?: string })["data-motion"];
}

beforeEach(() => vi.clearAllMocks());

describe("основната рамка и спряното движение", () => {
  it("с бисквитката sm_mo=off пише data-motion=off на <html>", async () => {
    expect(await dataMotion({ sm_mo: "off" })).toBe("off");
  });

  it("без бисквитка или с друга стойност не пише признак", async () => {
    expect(await dataMotion({})).toBeUndefined();
    expect(await dataMotion({ sm_mo: "on" })).toBeUndefined();
    expect(await dataMotion({ other: "off" })).toBeUndefined();
  });
});
