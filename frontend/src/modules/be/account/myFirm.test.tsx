import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const session = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { MyFirmScreen } from "./MyFirmScreen";

function firm(id: number, category: string): MeBusiness {
  return {
    id,
    name: "Фирма " + id,
    category,
    status: "approved",
    my_role: "owner",
    is_listed: true,
    entitlements: [],
    features: {},
    modules: [],
  };
}

async function show(...businesses: MeBusiness[]) {
  session.requireUser.mockResolvedValue({ kind: "business", businesses, isDemo: false });
  render(await MyFirmScreen());
}

describe("„Моята фирма“ — какво още предстои", () => {
  it("на ресторант не се казва, че цените му тепърва ще се променят: менютата са на картата", async () => {
    await show(firm(5, "venue"));
    expect(screen.getByText(t("firmHome.editSoon.venueText"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmHome.editSoon.text"))).not.toBeInTheDocument();
    expect(t("firmHome.editSoon.venueText")).toContain("Залите, менютата с цените им и условията");
  });

  it("на друг вид фирма — досегашното изречение", async () => {
    await show(firm(6, "photo"));
    expect(screen.getByText(t("firmHome.editSoon.text"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmHome.editSoon.venueText"))).not.toBeInTheDocument();
  });
});
