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

async function show(businesses: MeBusiness[], over: { isDemo?: boolean; verified?: boolean; query?: Record<string, string> } = {}) {
  session.requireUser.mockResolvedValue({
    kind: "business",
    businesses,
    isDemo: over.isDemo ?? false,
    user: { email_verified: over.verified ?? true },
  });
  render(await MyFirmScreen({ query: over.query }));
}

const createLinks = () => screen.queryAllByRole("link").filter((link) => link.getAttribute("href") === "/moyata-firma/nova");

describe("„Моята фирма“ — вписване на фирма", () => {
  it("без фирма: бутонът „Впишете фирмата си“ води към новата фирма", async () => {
    await show([]);
    expect(screen.getByText(t("firmHome.none.title"))).toBeInTheDocument();
    expect(createLinks()).toHaveLength(1);
    expect(createLinks()[0]).toHaveTextContent(t("firmPage.list.create"));
  });

  it("с фирма: връзка за още една", async () => {
    await show([firm(5, "venue")]);
    expect(createLinks()[0]).toHaveTextContent(t("firmPage.list.createMore"));
  });

  it("без потвърден имейл: няма връзка, казва се защо", async () => {
    await show([], { verified: false });
    expect(createLinks()).toHaveLength(0);
    expect(screen.getByText(t("firmPage.list.unverified"))).toBeInTheDocument();
  });

  it("пробният профил не вписва фирми", async () => {
    await show([firm(5, "venue")], { isDemo: true, verified: true });
    expect(createLinks()).toHaveLength(0);
  });

  it("след изтрита чернова се казва, че е изтрита", async () => {
    await show([], { query: { gotovo: "iztrita" } });
    expect(screen.getByText(t("firmPage.list.deleted"))).toBeInTheDocument();
  });
});

describe("„Моята фирма“ — какво още предстои", () => {
  it.each(["venue", "photo"])("на фирма (%s) предстоят само снимките", async (category) => {
    await show([firm(5, category)]);
    expect(screen.getByText(t("firmHome.editSoon.text"))).toBeInTheDocument();
    expect(t("firmHome.editSoon.text")).not.toMatch(/описание|цени|заетите дни/);
  });
});

describe("текстовете на „Моята фирма“", () => {
  it("връзката към публичната страница не се бърка с екрана „Страница на фирмата“", () => {
    for (const key of ["firmHome.list.view", "firmPage.page.view"] as const) {
      expect(t(key)).toMatch(/както я виждат двойките/);
      expect(t(key)).not.toMatch(/страницата на фирмата/i);
    }
  });

  it("водещото изречение казва какво се прави оттук", () => {
    for (const word of [/вписва/, /услугите/, /заетите/]) expect(t("firmHome.lead")).toMatch(word);
  });
});
