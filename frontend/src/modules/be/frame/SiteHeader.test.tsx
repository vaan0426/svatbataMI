import { render, screen } from "@testing-library/react";
import { cloneElement, isValidElement, Suspense, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const session = vi.hoisted(() => ({ getSessionState: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("@/lib/session/actions", () => ({ signOutAction: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

import { MobileMenu } from "./MobileMenu";
import { SiteHeader } from "./SiteHeader";

type Props = { children?: ReactNode; [key: string]: unknown };

/** За всяко място на входа в лентата: дали е вътре в <Suspense>. */
function accountLinksPlaces(node: ReactNode, inSuspense = false): boolean[] {
  if (Array.isArray(node)) return node.flatMap((child) => accountLinksPlaces(child, inSuspense));
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Props>;
  const type = element.type as unknown;
  if (typeof type === "function" && type.name === "AccountLinks") return [inSuspense];
  if (typeof type === "function" && type.name === "AccountSlot") {
    return accountLinksPlaces((type as (props: Props) => ReactNode)(element.props), inSuspense);
  }
  return accountLinksPlaces(element.props.children, inSuspense || type === Suspense);
}

/** Първият елемент в дървото, за който check е вярно (разгъва и AccountSlot). */
function findElement(node: ReactNode, check: (element: ReactElement<Props>) => boolean): ReactElement<Props> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, check);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const element = node as ReactElement<Props>;
  if (check(element)) return element;
  const type = element.type as unknown;
  if (typeof type === "function" && type.name === "AccountSlot") {
    return findElement((type as (props: Props) => ReactNode)(element.props), check);
  }
  return findElement(element.props.children, check);
}

const named = (name: string) => (element: ReactElement<Props>) =>
  typeof element.type === "function" && element.type.name === name;

async function resolveOwnLink(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveOwnLink));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<Props>;
  if (typeof element.type === "function" && element.type.name === "OwnLink") {
    return (element.type as (props: Props) => Promise<ReactNode>)(element.props);
  }
  if (element.props.children === undefined) return element;
  return cloneElement(element, {}, await resolveOwnLink(element.props.children));
}

/** Показва основните връзки и входа така, както ги дава лентата на компютър. */
async function renderDesktopLinks() {
  const header = SiteHeader();
  const main = findElement(header, named("MainLinks")) as ReactElement<Props>;
  const account = findElement(header, named("AccountLinks")) as ReactElement<Props>;
  const mainTree = (main.type as (props: Props) => ReactNode)(main.props);
  // Средната връзка чака сървъра: в пробата се пуска тя самата на мястото на <Suspense>.
  const mainOut = await resolveOwnLink(mainTree);
  const accountOut = await (account.type as (props: Props) => Promise<ReactNode>)(account.props);
  render(
    <>
      {mainOut}
      {accountOut}
    </>,
  );
}

function personalSession(kind: "personal" | "business") {
  return { status: "signed-in", session: { kind, isDemo: false, user: { email: "elena@primer.bg" } } };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("горната лента", () => {
  it("входът (чака сървъра) е в <Suspense> и на компютър, и на телефон — страницата не го чака", () => {
    const places = accountLinksPlaces(SiteHeader());
    expect(places).toEqual([true, true]);
  });

  it("менюто в ред е от 1024 px (lg); под това — бутонът „Меню“", () => {
    const nav = findElement(SiteHeader(), (element) => element.type === "nav") as ReactElement<Props>;
    expect(String(nav.props.className)).toContain("lg:flex");
    expect(String(nav.props.className)).not.toContain("md:flex");
    const { container } = render(
      <MobileMenu>
        <p>връзки</p>
      </MobileMenu>,
    );
    const details = container.querySelector("details") as HTMLElement;
    expect(details.className).toContain("lg:hidden");
    expect(details.className).not.toContain("md:hidden");
  });

  // Мярката в пиксели е гледана в браузър (320, 360 и 390): тук се пазят класовете, които я дават.
  it("на тесен екран бутонът „Меню“ е по-стегнат, а „Затворете“ остава само за четците", () => {
    const { container } = render(
      <MobileMenu>
        <p>връзки</p>
      </MobileMenu>,
    );
    const summary = container.querySelector("summary") as HTMLElement;
    expect(summary).toHaveClass("max-[360px]:px-3", "max-[360px]:gap-1.5");
    expect(screen.getByText(t("nav.closeMenu"))).toHaveClass("max-[380px]:sr-only");
    expect(findElement(SiteHeader(), (element) => String(element.props.className).includes("max-[360px]:gap-2"))).not.toBeNull();
  });

  it("имената: „Търсене“ и „Моята сватба“ (не „Търсачка“ и „Планер за сватбата“)", async () => {
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    await renderDesktopLinks();
    expect(screen.getByRole("link", { name: "Търсене" })).toHaveAttribute("href", "/tarsene");
    expect(screen.getByRole("link", { name: "Моята сватба" })).toHaveAttribute("href", "/moyata-svatba");
    expect(screen.queryByText("Търсачка")).toBeNull();
    expect(screen.queryByText("Планер за сватбата")).toBeNull();
  });

  it("влязла двойка вижда „Моята сватба“ само веднъж", async () => {
    session.getSessionState.mockResolvedValue(personalSession("personal"));
    await renderDesktopLinks();
    expect(screen.getAllByRole("link", { name: t("nav.account.myWedding") })).toHaveLength(1);
    expect(screen.getByRole("link", { name: t("nav.account.profile") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("nav.signOut") })).toBeInTheDocument();
  });

  it("влязла фирма вижда „Моята фирма“ на мястото на „Моята сватба“ — веднъж", async () => {
    session.getSessionState.mockResolvedValue(personalSession("business"));
    await renderDesktopLinks();
    expect(screen.getAllByRole("link", { name: t("nav.account.myFirm") })).toHaveLength(1);
    expect(screen.getByRole("link", { name: t("nav.account.myFirm") })).toHaveAttribute("href", "/moyata-firma");
    expect(screen.queryByRole("link", { name: t("nav.planner") })).toBeNull();
    const links = screen.getAllByRole("link").map((link) => link.textContent);
    expect(links).toEqual([t("nav.search"), t("nav.account.myFirm"), t("nav.forFirms"), t("nav.account.profile")]);
  });

  it.each([["signed-out"], ["unavailable"]])("%s: средната връзка е „Моята сватба“", async (status) => {
    session.getSessionState.mockResolvedValue({ status });
    await renderDesktopLinks();
    expect(screen.getByRole("link", { name: t("nav.planner") })).toHaveAttribute("href", "/moyata-svatba");
    expect(screen.queryByRole("link", { name: t("nav.account.myFirm") })).toBeNull();
  });
});
