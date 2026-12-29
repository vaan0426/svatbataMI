import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeUser } from "@/lib/api/types";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/profil", redirect: vi.fn() }));

const session = vi.hoisted(() => ({
  requireUser: vi.fn(),
  requireUserState: vi.fn(),
  currentPath: vi.fn(),
}));
vi.mock("@/lib/session", () => session);
vi.mock("@/lib/session/actions", () => ({ signOutAction: vi.fn(), signOutEverywhereAction: vi.fn() }));
vi.mock("@/modules/be/auth/actions", () => ({ resendForSessionAction: vi.fn() }));
vi.mock("@/modules/be/profile/actions", () => ({ updateProfileAction: vi.fn(), signOutEverywhereFormAction: vi.fn() }));

import { ProfileScreen } from "../profile/ProfileScreen";

import { AccountBody } from "./AccountFrame";

function makeSession(user: Partial<MeUser> = {}, isDemo = false): Session {
  return {
    user: {
      id: 1,
      email: "elena@primer.bg",
      names: { first_name: "Елена", last_name: "" },
      is_staff: false,
      email_verified: true,
      account_kind: "personal",
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "bg",
      is_demo: false,
      ...user,
    },
    weddings: [],
    businesses: [],
    plan: null,
    kind: "personal",
    isDemo,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("рамката след вход", () => {
  it("сървърът не отговаря → „Опитайте пак“ вътре в рамката (зарежда същата страница наново)", async () => {
    session.requireUserState.mockResolvedValue({ status: "unavailable", failure: { ok: false, status: 0, code: "unreachable" } });
    session.currentPath.mockResolvedValue("/moyata-svatba");
    render(await AccountBody({ children: <p>страницата</p> }));
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.unreachable"));
    expect(screen.getByRole("link", { name: t("states.retry") })).toHaveAttribute("href", "/moyata-svatba");
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.queryByText("страницата")).toBeNull();
  });

  it("пробният профил → бележката над всяка страница", async () => {
    session.requireUserState.mockResolvedValue({ status: "signed-in", session: makeSession({}, true) });
    render(await AccountBody({ children: <p>страницата</p> }));
    expect(screen.getByText(t("states.demoProfile"))).toBeInTheDocument();
    expect(screen.getByText("страницата")).toBeInTheDocument();
  });

  it("непотвърден имейл: на двойката — за сватбата; на фирмата — без сватба", async () => {
    session.requireUserState.mockResolvedValue({
      status: "signed-in",
      session: makeSession({ email_verified: false }),
    });
    const { unmount } = render(await AccountBody({ children: <p>страницата</p> }));
    expect(screen.getByText(t("auth.banner.text", { email: "elena@primer.bg" }))).toBeInTheDocument();
    unmount();
    session.requireUserState.mockResolvedValue({
      status: "signed-in",
      session: { ...makeSession({ email_verified: false, account_kind: "business" }), kind: "business" },
    });
    render(await AccountBody({ children: <p>страницата</p> }));
    expect(screen.getByText(t("auth.banner.textBusiness", { email: "elena@primer.bg" }))).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/сватба/);
  });

  it("обикновен профил → без бележката", async () => {
    session.requireUserState.mockResolvedValue({ status: "signed-in", session: makeSession() });
    render(await AccountBody({ children: <p>страницата</p> }));
    expect(screen.queryByText(t("states.demoProfile"))).toBeNull();
  });
});

describe("темата по роли в рамката след вход", () => {
  const themeArea = () => document.querySelector<HTMLElement>("[data-theme-area]");

  it("двойката остава в основната тема — без атрибути", async () => {
    session.requireUserState.mockResolvedValue({ status: "signed-in", session: makeSession() });
    render(await AccountBody({ children: <p>страницата</p> }));
    expect(document.querySelector("[data-theme], [data-theme-area]")).toBeNull();
  });

  it("фирмата: менюто и страницата са в темата на нейния вид, върху нейния фон", async () => {
    session.requireUserState.mockResolvedValue({
      status: "signed-in",
      session: {
        ...makeSession({ account_kind: "business", role: "vendor" }),
        businesses: [{ category: "catering" }],
        kind: "business",
      },
    });
    render(await AccountBody({ children: <p>страницата</p> }));
    const area = themeArea() as HTMLElement;
    expect(area).toHaveAttribute("data-theme", "ket");
    expect(area.className).toContain("bg-page");
    expect(area).toContainElement(screen.getByRole("main"));
    expect(area).toContainElement(screen.getByRole("navigation", { name: t("nav.account.menu") }));
  });

  it("избраното в менюто: светла подложка и лента вляво, не запълване с акцента", async () => {
    session.requireUserState.mockResolvedValue({ status: "signed-in", session: makeSession() });
    render(await AccountBody({ children: <p>страницата</p> }));
    const current = screen.getByRole("link", { name: t("nav.account.profile") });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current.className.split(" ")).toEqual(expect.arrayContaining(["bg-tint", "text-main", "before:w-[3px]"]));
    expect(current.className.split(" ")).not.toContain("text-ink");
    expect(screen.getByRole("link", { name: t("nav.account.myWedding") }).className.split(" ")).toContain("text-ink");
  });
});

describe("„Профил“ в пробния профил", () => {
  it("данните се виждат, но няма форма, „нова парола“ и „изход от всички устройства“; обикновеният изход остава", async () => {
    session.requireUser.mockResolvedValue(makeSession({ email: "demo@svatbatami.example" }, true));
    render(await ProfileScreen());
    expect(screen.getByText("Елена")).toBeInTheDocument();
    expect(screen.getByText(t("profile.form.languageBg"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: t("profile.form.submit") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("profile.password.link") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("profile.signOut.everywhere") })).toBeNull();
    expect(screen.getByRole("button", { name: t("nav.signOut") })).toBeInTheDocument();
  });

  it("обикновен профил — формата и бутоните са там", async () => {
    session.requireUser.mockResolvedValue(makeSession());
    render(await ProfileScreen());
    expect(screen.getByRole("button", { name: t("profile.form.submit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("profile.password.link") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("profile.signOut.everywhere") })).toBeInTheDocument();
  });
});
