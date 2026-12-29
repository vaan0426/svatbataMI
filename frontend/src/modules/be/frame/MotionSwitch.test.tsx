import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const store = vi.hoisted(() => ({
  value: undefined as string | undefined,
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
}));
const next = vi.hoisted(() => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("next/headers", () => next);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { toggleMotionAction } from "./motionAction";
import { SiteFooter } from "./SiteFooter";

beforeEach(() => {
  vi.clearAllMocks();
  store.value = undefined;
  store.get.mockImplementation(() => (store.value === undefined ? undefined : { value: store.value }));
  next.cookies.mockResolvedValue(store);
  next.headers.mockResolvedValue(new Headers({ "x-forwarded-proto": "https" }));
});

describe("бутонът „Спрете движението“", () => {
  it("е в долната лента, без долната лента да чете бисквитки", () => {
    render(<SiteFooter />);
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute("type", "submit");
    // Двата надписа са в един бутон; кой се вижда, решава само CSS по признака на <html>.
    expect(screen.getByText(t("nav.motion.stop"))).toHaveClass("in-data-[motion=off]:hidden");
    expect(screen.getByText(t("nav.motion.start"))).toHaveClass("hidden", "in-data-[motion=off]:inline");
    expect(next.cookies).not.toHaveBeenCalled();
  });

  it("когато устройството иска по-малко движение, на мястото на бутона стои изречение", () => {
    render(<SiteFooter />);
    expect(screen.getByRole("button").closest("form")).toHaveClass("motion-reduce:hidden");
    expect(screen.getByText(t("nav.motion.device"))).toHaveClass("hidden", "motion-reduce:flex");
  });

  it("първото натискане спира и помни една година на това устройство", async () => {
    await toggleMotionAction();
    expect(store.set).toHaveBeenCalledWith("sm_mo", "off", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: true,
      maxAge: 365 * 24 * 60 * 60,
    });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("второто пуска: бисквитката се маха", async () => {
    store.value = "off";
    await toggleMotionAction();
    expect(store.delete).toHaveBeenCalledWith("sm_mo");
    expect(store.set).not.toHaveBeenCalled();
  });

  it("друга запазена стойност не се брои за спряно движение", async () => {
    store.value = "on";
    await toggleMotionAction();
    expect(store.set).toHaveBeenCalled();
    expect(store.delete).not.toHaveBeenCalled();
  });
});
