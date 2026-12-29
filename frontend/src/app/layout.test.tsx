// Бутонът „Спрете движението“ действа само ако основната рамка прочете бисквитката и сложи
// признака на <html>: без него правилото в globals.css няма за какво да се хване.
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const next = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => next);
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font" });
  return { Manrope: font, Marck_Script: font, Playfair_Display: font };
});

import { Curtain } from "@/ui/Curtain";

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

describe("основната рамка и завесата", () => {
  it("завесата стои веднъж в <body>, след страницата — и при спряно движение", async () => {
    for (const cookie of [undefined, { name: "sm_mo", value: "off" }]) {
      next.cookies.mockResolvedValue({ get: () => cookie });
      const html = await RootLayout({ children: <main />, params: Promise.resolve({}) });
      const body = (html.props as { children: ReactElement<{ children: ReactNode }> }).children;
      expect(body.type).toBe("body");
      const inside = Children.toArray(body.props.children).map((child) => (isValidElement(child) ? child.type : child));
      expect(inside).toEqual(["main", Curtain]);
    }
  });
});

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
