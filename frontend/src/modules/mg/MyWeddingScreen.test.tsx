import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeWedding, Wedding } from "@/lib/api/types";
import { basicsPath, BUDGET_PATH } from "@/lib/routes";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const api = vi.hoisted(() => ({ listWeddings: vi.fn(), getCities: vi.fn(), getWeddingBudget: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./wedding/actions", () => ({ createWeddingAction: vi.fn(), updateWeddingAction: vi.fn() }));

import { MyWeddingScreen } from "./MyWeddingScreen";

const WEDDING = {
  id: 7,
  title: "Елена и Георги",
  date: "2099-09-24",
  country: "BG",
  city: "sofia",
  latitude: null,
  longitude: null,
  expected_guests: 120,
  currency: "EUR",
  venue: null,
  layout: null,
  menu: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
} satisfies Wedding;

function meWedding(role: MeWedding["my_role"]): MeWedding {
  return {
    id: 7,
    title: WEDDING.title,
    date: WEDDING.date,
    my_role: role,
    rights: role === "helper" ? ["profile:read"] : ["profile:read", "profile:write"],
    plan: { code: "wedding_free", state: "active", valid_until: null },
    features: {},
  };
}

function makeSession(role: MeWedding["my_role"], isDemo: boolean): Session {
  return {
    user: {
      id: 1,
      email: "x@primer.bg",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: true,
      account_kind: "personal",
      role: "couple",
      firm_kind: "",
      phone: "",
      country: "",
      language: "",
      is_demo: isDemo,
    },
    weddings: [meWedding(role)],
    businesses: [],
    plan: null,
    kind: "personal",
    isDemo,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { count: 1, next: null, previous: null, results: [WEDDING] } });
  api.getCities.mockResolvedValue({ ok: true, data: [] });
});

describe("„Моята сватба“", () => {
  it("пробният профил: сватбата се вижда, но няма форма за промяна и за нова сватба", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", true));
    render(await MyWeddingScreen());
    expect(screen.getByRole("heading", { level: 1, name: WEDDING.title })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("wedding.edit.submit") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("всяка част от подготовката има своя икона", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", true));
    render(await MyWeddingScreen());
    const icons = screen.getAllByRole("article").map((tile) => tile.querySelector("svg")?.innerHTML);
    expect(icons.length).toBeGreaterThanOrEqual(7);
    expect(icons).not.toContain(undefined);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("плочката за запитванията води към тях — само за който може да ги чете", async () => {
    const owner = makeSession("owner", false);
    owner.weddings[0]!.rights = ["profile:read", "inquiries:read"];
    session.requireUser.mockResolvedValue(owner);
    const view = render(await MyWeddingScreen());
    expect(screen.getByRole("link", { name: t("wedding.parts.inquiries.action") })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania",
    );
    // The tile has the same name as the screen it opens.
    expect(screen.getByRole("heading", { name: t("nav.pages.inquiries") })).toBeInTheDocument();
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.queryByRole("link", { name: t("wedding.parts.inquiries.action") })).toBeNull();
  });

  it("плочката „Разходи“ и краткият сбор водят към екрана — само за двамата", async () => {
    const owner = makeSession("owner", true);
    owner.weddings[0]!.rights = ["profile:read", "budget:read"];
    session.requireUser.mockResolvedValue(owner);
    api.getWeddingBudget.mockResolvedValue({
      ok: true,
      data: {
        currency: "EUR",
        guest_count: 100,
        food: "0.00",
        hall: "0.00",
        services: "900.00",
        reserve: "0.00",
        total: "900.00",
        paid: "0.00",
        remaining: "900.00",
        budget_total: null,
        over_budget: false,
        hall_on_request: false,
      },
    });
    const view = render(await MyWeddingScreen());
    for (const name of [t("wedding.parts.budget.action"), t("budget.allLink")]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", BUDGET_PATH);
    }
    const tile = screen.getByRole("heading", { name: t("wedding.parts.budget.title"), level: 3 }).closest("article")!;
    expect(tile).not.toHaveTextContent(t("states.coming"));
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.queryByRole("link", { name: t("wedding.parts.budget.action") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("budget.allLink") })).toBeNull();
  });

  it("плочката „Гости“ работи и е безплатна — връзка само за който вижда гостите", async () => {
    const owner = makeSession("owner", true);
    owner.weddings[0]!.rights = ["profile:read", "guests:read"];
    owner.weddings[0]!.features = { guest_details: { mode: "full", limit: 10, used: 0 } };
    session.requireUser.mockResolvedValue(owner);
    const view = render(await MyWeddingScreen());
    const link = screen.getByRole("link", { name: t("wedding.parts.guests.action") });
    expect(link).toHaveAttribute("href", "/moyata-svatba/gosti");
    const tile = link.closest("article")!;
    expect(tile).toHaveTextContent(t("plan.free"));
    expect(tile).not.toHaveTextContent(t("states.coming"));
    expect(tile).toHaveTextContent(t("wedding.allowance.detailedList"));
    // Платеното още го няма: „Досега: 0 от 10“ би изглеждало като празен и ограничен списък.
    expect(tile).not.toHaveTextContent(t("wedding.allowance.used", { used: "0", limit: "10" }));
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.queryByRole("link", { name: t("wedding.parts.guests.action") })).toBeNull();
  });

  it("„Основни данни“ стоят веднага под горната част — и за пробната двойка, без форма", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", true));
    render(await MyWeddingScreen());
    const title = screen.getByRole("heading", { level: 2, name: t("wedding.edit.title") });
    // „Разходи“ и „Гости“ водят към тази котва.
    expect(title).toHaveAttribute("id", "edit-title");
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toBe(title);
    expect(screen.getByRole("link", { name: t("wedding.basics.change") })).toHaveAttribute("href", basicsPath);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("собственик (не пробен) — формата вече е на своя страница, тук е връзката към нея", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", false));
    render(await MyWeddingScreen());
    expect(screen.getByRole("link", { name: t("wedding.basics.change") })).toHaveAttribute("href", basicsPath);
    expect(screen.queryByRole("button", { name: t("wedding.edit.submit") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
  });

  it("поканен (кум) в чужда предстояща сватба без своя → може да започне своя", async () => {
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.getByRole("heading", { name: t("wedding.create.ownTitle") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("wedding.create.submit") })).toBeInTheDocument();
  });
});
