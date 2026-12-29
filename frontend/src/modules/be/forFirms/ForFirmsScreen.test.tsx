import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const api = vi.hoisted(() => ({ getSiteStatus: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSessionState: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { ForFirmsScreen } from "./ForFirmsScreen";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const show = async () => render(await ForFirmsScreen());

const signedIn = (kind: "business" | "personal", isDemo = false) =>
  session.getSessionState.mockResolvedValue({ status: "signed-in", session: { kind, isDemo } });

/** Влязлият не вижда стъпките за регистрация; плановете и „Предстои“ остават. */
function noRegistrationSteps() {
  expect(screen.queryByRole("heading", { name: t("forFirms.join.title") })).toBeNull();
  expect(screen.queryByText(t("forFirms.join.register.title"))).toBeNull();
  expect(screen.queryByText(t("forFirms.join.now"))).toBeNull();
  expect(document.querySelector("ol")).toBeNull();
  expect(screen.getByRole("heading", { name: t("forFirms.plans.title") })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: t("forFirms.join.soon.title") })).toBeInTheDocument();
}

beforeEach(() => {
  session.getSessionState.mockResolvedValue({ status: "signed-out" });
  api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: true });
});

describe("ForFirmsScreen (/za-firmi)", () => {
  it("казва, че фирмата сама се вписва — без обещание и без измислен адрес", async () => {
    await show();
    const join = screen.getByRole("heading", { level: 2, name: t("forFirms.join.title") }).closest("section") as HTMLElement;
    expect(within(join).getByRole("status")).toHaveTextContent(t("forFirms.join.now"));
    expect(document.body.textContent).not.toMatch(/още не може сама|още не е отворено/);
    expect(document.body.textContent).not.toMatch(/Пишете ни|ще ви пишем|как да се включите/i);
    expect(document.body.textContent).not.toMatch(/@/);
    expect(screen.getByText(t("forFirms.cta.text"))).toBeInTheDocument();
  });

  it("казва какво фирмата вече прави сама и какво предстои", async () => {
    await show();
    const notice = screen.getByRole("status");
    for (const own of [/Моята фирма/, /услуги и цени/, /заетите дни/, /залите с подредбите и масите/, /менютата с ястията и алергените/, /условията/]) {
      expect(notice).toHaveTextContent(own);
    }
    const soon = screen.getByRole("heading", { name: t("forFirms.join.soon.title") }).closest("section") as HTMLElement;
    for (const later of [/Предстои/, /добавя снимки/, /другите видове фирми/]) {
      expect(soon).toHaveTextContent(later);
    }
    // Every kind of firm already answers inquiries, sends offers and follows its deals.
    for (const now of [/отговаряте на запитванията/, /изпращате оферти/, /следите сделките/]) expect(notice).toHaveTextContent(now);
    // Старото изречение вече не е вярно.
    expect(document.body.textContent).not.toMatch(/още не може да се въвежда|цените от вас/);
  });

  it("трите стъпки и „Предстои“ са h3 в раздела, не нови раздели", async () => {
    await show();
    const steps = document.querySelector("ol") as HTMLElement;
    const headings = within(steps).getAllByRole("heading");
    expect(headings.map((heading) => heading.tagName)).toEqual(["H3", "H3", "H3"]);
    expect(headings[2]).toHaveTextContent(t("forFirms.join.firm.title"));
    expect(screen.getByRole("heading", { name: t("forFirms.join.soon.title") }).tagName).toBe("H3");
  });

  it("регистрацията за фирма води към /registracia с избран профил за фирма", async () => {
    await show();
    for (const link of screen.getAllByRole("link", { name: t("forFirms.cta.register") })) {
      expect(link).toHaveAttribute("href", "/registracia?kind=business");
    }
  });

  it("посетител вижда регистрацията два пъти и входа; „Моята фирма“ няма", async () => {
    await show();
    expect(screen.getAllByRole("link", { name: t("forFirms.cta.register") })).toHaveLength(2);
    expect(screen.getByRole("link", { name: t("forFirms.cta.signIn") })).toHaveAttribute("href", "/vhod");
    expect(screen.queryByRole("link", { name: t("forFirms.signedIn.toMyFirm") })).toBeNull();
    expect(screen.queryByText(t("forFirms.signedIn.personal"))).toBeNull();
  });

  it("влязла фирма (и пробният ресторант) има само една връзка — към „Моята фирма“", async () => {
    for (const isDemo of [false, true]) {
      signedIn("business", isDemo);
      api.getSiteStatus.mockResolvedValue({ demo: isDemo, demo_venue: isDemo, mail: false });
      const view = await show();
      expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
        ["Към „Моята фирма“", "/moyata-firma"],
      ]);
      // Предупреждението е за регистрацията, а тя тук не се предлага.
      expect(screen.queryByText(t("auth.mailOff.register"))).toBeNull();
      noRegistrationSteps();
      view.unmount();
    }
  });

  it("влязла двойка няма нито един от бутоните, а изречение, че страницата е за фирми", async () => {
    signedIn("personal");
    await show();
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.getByText(/Тази страница е за фирми/)).toBeInTheDocument();
    noRegistrationSteps();
  });

  it("сървърът не казва кой е влязъл — страницата е както за посетител", async () => {
    session.getSessionState.mockResolvedValue({ status: "unavailable", failure: { ok: false, status: 0 } });
    await show();
    expect(screen.getAllByRole("link", { name: t("forFirms.cta.register") })).toHaveLength(2);
  });

  it("с писма: кани да се впише сега и няма предупреждение за писмата", async () => {
    await show();
    expect(screen.queryByText(t("auth.mailOff.register"))).toBeNull();
    expect(screen.getByText(t("forFirms.cta.text"))).toBeInTheDocument();
    expect(screen.getByText(t("forFirms.join.verify.text"))).toBeInTheDocument();
  });

  it("без писма: казва, че регистрацията не може да се довърши, и не кани „сега“", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: true, demo_venue: true, mail: false });
    await show();
    const join = screen.getByRole("heading", { level: 2, name: t("forFirms.join.title") }).closest("section") as HTMLElement;
    expect(within(join).getByText(t("auth.mailOff.register"))).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Направете го сега|Изпращаме ви писмо/);
    expect(screen.getByText(t("forFirms.cta.textNoMail"))).toBeInTheDocument();
    expect(screen.getByText(t("forFirms.join.verify.textNoMail"))).toBeInTheDocument();
  });
});
