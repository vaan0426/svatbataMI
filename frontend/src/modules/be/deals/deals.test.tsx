import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { CoupleDeal, CoupleDealRow, DealMark, DealVersion } from "@/lib/api/deals";
import type { MeWedding } from "@/lib/api/types";
import type { Session } from "@/lib/session";

// Екраните на сделките на двойката: какво се вижда, кой може да пише и какво не се казва.

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({
  listWeddings: vi.fn(),
  listCoupleDeals: vi.fn(),
  getCoupleDeal: vi.fn(),
  getDealTotals: vi.fn(),
  getBusiness: vi.fn(),
  getSiteStatus: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./couple/actions", () => ({
  markSumAction: vi.fn(),
  confirmMarkAction: vi.fn(),
  takeBackMarkAction: vi.fn(),
  cancelDealAction: vi.fn(),
}));

import { CoupleDealScreen } from "./couple/CoupleDealScreen";
import { CoupleDealsScreen } from "./couple/CoupleDealsScreen";
import type { Query } from "./shared/steps";

const NBSP = "\u00a0";

function meWedding(id: number, role: MeWedding["my_role"] = "owner"): MeWedding {
  return {
    id,
    title: "Мария и Георги",
    date: null,
    my_role: role,
    rights: role === "helper" ? ["profile:read"] : ["budget:read", "inquiries:read", "inquiries:write"],
    plan: { code: "free", state: "active", valid_until: null },
    features: {},
  };
}

function signedIn({ demo = false, verified = true, weddings = [meWedding(7)], kind = "personal" } = {}) {
  session.requireUser.mockResolvedValue({
    user: { email_verified: verified },
    weddings,
    businesses: [],
    plan: null,
    kind,
    isDemo: demo,
  } as unknown as Session);
}

const BOTH: DealMark = {
  id: 31,
  amount: "200.00",
  currency: "EUR",
  moved_on: "2026-12-20",
  note: "По банка",
  state: "both_sides",
  couple_marked_at: "2026-12-20T10:00:00Z",
  firm_marked_at: "2026-12-21T10:00:00Z",
};
const BY_FIRM: DealMark = {
  id: 32,
  amount: "100.00",
  currency: "EUR",
  moved_on: "2026-12-26",
  note: "",
  state: "one_side",
  couple_marked_at: null,
  firm_marked_at: "2026-12-26T10:00:00Z",
};
const BY_COUPLE: DealMark = {
  ...BY_FIRM,
  id: 33,
  amount: "350.50",
  couple_marked_at: "2026-12-27T10:00:00Z",
  firm_marked_at: null,
};

function version(number: number, price: string): DealVersion {
  return {
    number,
    terms: {
      offer: {
        included: `Осем часа снимане, версия ${number}.`,
        final_price: price,
        deposit_amount: "400.00",
        currency: "EUR",
        performance_date: "2027-07-17",
        cancellation_terms: "Отказ до 30 дни преди датата.",
      },
      seller: { name: "Студио Светлина", kind: "photo", city: "София", address: "", phone: "0888", website: "" },
    },
    hash: `hash-${number}`,
    terms_version: 1,
    accepted_at: "2026-12-29T09:00:00Z",
  };
}

const ROW: CoupleDealRow = {
  id: 2,
  category: "photo",
  stage: "agreed",
  created_at: "2026-12-29T09:00:00Z",
  version_number: 1,
  final_price: "1600.00",
  currency: "EUR",
  performance_date: "2027-07-17",
  business: { id: 5, name: "Студио Светлина" },
  inquiry: 11,
  hidden_from_partner: false,
};

const DEAL: CoupleDeal = {
  ...ROW,
  version: version(1, "1600.00"),
  earlier_versions: [],
  instalments: [
    {
      id: 3,
      kind: "deposit",
      amount: "400.00",
      currency: "EUR",
      due_date: null,
      marked_by_one: "100.00",
      marked_by_both: "200.00",
      left: "100.00",
      marks: [BOTH, BY_FIRM],
    },
    {
      id: 4,
      kind: "rest",
      amount: "1200.00",
      currency: "EUR",
      due_date: "2027-07-17",
      marked_by_one: "1200.00",
      marked_by_both: "0.00",
      left: "0.00",
      marks: [BY_COUPLE],
    },
  ],
  cancellation: null,
};

const CANCELLED: CoupleDeal = {
  ...DEAL,
  stage: "cancelled",
  cancellation: { side: "firm", reason: "Имам операция.", at: "2026-12-29T12:00:00Z" },
};

const TOTALS = { agreed: "1850.00", marked_by_both: "200.00", next_due: { date: "2027-07-17", amount: "700.00" } };
const NOT_FOUND = { ok: false as const, status: 404 };

beforeEach(() => {
  vi.clearAllMocks();
  signedIn();
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { results: [{ id: 7, date: null }] } });
  api.listCoupleDeals.mockResolvedValue({ ok: true, data: [ROW] });
  api.getCoupleDeal.mockResolvedValue({ ok: true, data: DEAL });
  api.getDealTotals.mockResolvedValue({ ok: true, data: { currency: "EUR", deals: TOTALS } });
  api.getBusiness.mockResolvedValue({ ok: true, data: { is_demo: false } });
  api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: true });
});

const showList = async () => render(await CoupleDealsScreen());
const showDeal = async (query: Query = {}, rawDeal = "2") => render(await CoupleDealScreen({ rawDeal, query }));

/** Всичко, което човек чете на екрана. */
const page = () => document.body.textContent ?? "";

describe("„Сделки“ на двойката — списъкът", () => {
  it("числата горе са тези на сървъра", async () => {
    await showList();
    expect(page()).toContain(`1${NBSP}850${NBSP}€`);
    expect(page()).toContain(`200${NBSP}€`);
    expect(page()).toContain("17 юли 2027\u00a0г.");
    expect(page()).toContain(t("deals.summary.nextLeft", { amount: `700${NBSP}€` }));
    expect(api.getDealTotals).toHaveBeenCalledWith("at", 7);
  });

  // next_due: the server adds up everything not marked for the earliest day.
  it("най-ранният срок казва колко общо е неотбелязано за него", async () => {
    await showList();
    expect(page()).toContain("Най-ранен срок с неотбелязана сума");
    expect(page()).toContain(`общо неотбелязано за този срок: 700${NBSP}€`);
    expect(page()).not.toContain("Следващ срок");
  });

  it("обща и скрита сделка с една фирма са два реда; само скритата носи знака", async () => {
    const hidden = { ...ROW, id: 3, final_price: "250.00", hidden_from_partner: true };
    api.listCoupleDeals.mockResolvedValue({ ok: true, data: [hidden, ROW] });
    await showList();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText(t("deals.hidden"))).toBeInTheDocument();
    expect(within(rows[1]!).queryByText(t("deals.hidden"))).toBeNull();
    const links = screen.getAllByRole("link", { name: /Отворете (скритата )?сделка/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/moyata-svatba/sdelki/3", "/moyata-svatba/sdelki/2"]);
    expect(new Set(links.map((link) => link.getAttribute("aria-label"))).size).toBe(2);
    // Фирмата се пита веднъж.
    expect(api.getBusiness).toHaveBeenCalledTimes(1);
  });

  it("връзките не се теглят предварително", async () => {
    await showList();
    for (const link of screen.getAllByRole("link")) {
      if (link.getAttribute("href")?.startsWith("/moyata-svatba/sdelki") || link.getAttribute("href")?.startsWith("/firmi")) {
        expect(link).toHaveAttribute("data-prefetch", "false");
      }
    }
  });

  it("връзка към страницата на фирмата има само когато тя се вижда", async () => {
    await showList();
    expect(screen.getByRole("link", { name: t("deals.list.firmPage") })).toHaveAttribute("href", "/firmi/5");
    document.body.innerHTML = "";
    api.getBusiness.mockResolvedValue(NOT_FOUND);
    await showList();
    expect(screen.queryByRole("link", { name: t("deals.list.firmPage") })).toBeNull();
  });

  it("обновявана сделка го казва тихо; примерна фирма носи знака си", async () => {
    api.listCoupleDeals.mockResolvedValue({ ok: true, data: [{ ...ROW, version_number: 3 }] });
    api.getBusiness.mockResolvedValue({ ok: true, data: { is_demo: true } });
    await showList();
    expect(page()).toContain(t("deals.list.version", { number: 3 }));
    expect(page()).toContain(t("states.demoMark"));
  });

  it("отменената обновявана сделка не казва коя версия е сега", async () => {
    api.listCoupleDeals.mockResolvedValue({ ok: true, data: [{ ...ROW, version_number: 2, stage: "cancelled" }] });
    await showList();
    expect(page()).toContain("последната приета е версия 2.");
    expect(page()).not.toContain("сега е версия");
  });

  it("празен списък казва как се стига до сделка", async () => {
    api.listCoupleDeals.mockResolvedValue({ ok: true, data: [] });
    await showList();
    expect(screen.getByText(t("deals.list.emptyTitle"))).toBeInTheDocument();
    expect(screen.getByText(t("deals.list.emptyText"))).toBeInTheDocument();
    expect(screen.queryByText(t("deals.summary.title"))).toBeNull();
  });

  it("помощник в сватбата не вижда сделки и сървърът не се пита", async () => {
    signedIn({ weddings: [meWedding(7, "helper")] });
    await showList();
    expect(screen.getByText(t("deals.list.onlyCouple"))).toBeInTheDocument();
    expect(api.listCoupleDeals).not.toHaveBeenCalled();
  });

  it("без сватба и с профил за фирма", async () => {
    api.listWeddings.mockResolvedValue({ ok: true, data: { results: [] } });
    await showList();
    expect(screen.getByText(t("deals.list.noWedding"))).toBeInTheDocument();
    signedIn({ kind: "business" });
    await expect(CoupleDealsScreen()).rejects.toThrow("redirect:/moyata-svatba");
  });

  it("отказ за списъка е обяснен, а не празен екран", async () => {
    api.listCoupleDeals.mockResolvedValue({ ok: false, status: 500 });
    await showList();
    expect(screen.getByRole("alert")).toHaveTextContent(t("deals.list.failed"));
  });
});

describe("картонът на сделката", () => {
  it("заключеният текст, отпечатъкът и по-ранните версии", async () => {
    api.getCoupleDeal.mockResolvedValue({
      ok: true,
      data: { ...DEAL, version: version(3, "1600.00"), earlier_versions: [version(2, "1500.00"), version(1, "1400.00")] },
    });
    await showDeal();
    expect(page()).toContain("Осем часа снимане, версия 3.");
    expect(page()).toContain(t("deals.card.locked", { date: "29 декември 2026\u00a0г." }));
    expect(page()).toContain(t("deals.card.hash", { hash: "hash-3" }));
    // The code of the text stands folded, with a sentence what it is for.
    const code = screen.getAllByText(t("deals.card.hashTitle"))[0]!.closest("details")!;
    expect(code.open).toBe(false);
    expect(code).toHaveTextContent(t("deals.card.hashText"));
    const earlier = [...document.querySelectorAll('section[aria-labelledby="earlier-title"] > details')] as HTMLDetailsElement[];
    expect(earlier.map((item) => item.querySelector("summary")?.textContent)).toEqual([
      t("deals.earlier.summary", { number: 2, price: `1${NBSP}500${NBSP}€` }),
      t("deals.earlier.summary", { number: 1, price: `1${NBSP}400${NBSP}€` }),
    ]);
    expect(earlier.every((item) => !item.open)).toBe(true);
    // Празни полета на фирмата (адрес, сайт) не се изписват.
    expect(screen.queryByText(t("deals.terms.address"))).toBeNull();
    expect(screen.queryByText(t("deals.terms.website"))).toBeNull();
  });

  it("води обратно към запитването и разговора — и в пробната сватба", async () => {
    for (const demo of [false, true]) {
      signedIn({ demo });
      const view = await showDeal();
      expect(screen.getByRole("link", { name: t("deals.card.toInquiry") })).toHaveAttribute(
        "href",
        "/moyata-svatba/zapitvania/11",
      );
      view.unmount();
    }
  });

  it("при запитване до няколко фирми връзката отваря разговора с тази", async () => {
    api.getCoupleDeal.mockResolvedValue({ ok: true, data: { ...DEAL, inquiry_recipient: 21 } });
    await showDeal();
    expect(screen.getByRole("link", { name: t("deals.card.toInquiry") })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/11#firma-21",
    );
  });

  it("отменена сделка: за версията не пише, че важи сега", async () => {
    await showDeal();
    expect(screen.getByText("Версия 1 — тази важи сега")).toBeInTheDocument();
    document.body.innerHTML = "";
    api.getCoupleDeal.mockResolvedValue({ ok: true, data: CANCELLED });
    await showDeal();
    expect(screen.getByText("Версия 1 — последната приета")).toBeInTheDocument();
    expect(page()).not.toContain("важи сега");
  });

  it("запазено капаро, различно от това в новия текст, е обяснено; иначе — без бележка", async () => {
    const note = t("deals.instalments.keptDeposit");
    for (const [number, amount, shown] of [
      [2, "300.00", true],
      [2, "400.00", false],
      [1, "300.00", false],
    ] as const) {
      const [deposit, rest] = DEAL.instalments;
      api.getCoupleDeal.mockResolvedValue({
        ok: true,
        data: { ...DEAL, version: version(number, "1600.00"), instalments: [{ ...deposit!, amount }, rest!] },
      });
      const view = await showDeal();
      expect(screen.queryAllByText(note)).toHaveLength(shown ? 1 : 0);
      view.unmount();
    }
  });

  it("сделка без запитване няма връзка към него", async () => {
    api.getCoupleDeal.mockResolvedValue({ ok: true, data: { ...DEAL, inquiry: null } });
    await showDeal();
    expect(screen.queryByRole("link", { name: t("deals.card.toInquiry") })).toBeNull();
    expect(document.querySelector('a[href*="zapitvania"]')).toBeNull();
  });

  it("отметките казват кой и кога, и кое чака — без „платени“", async () => {
    await showDeal();
    expect(page()).toContain(t("deals.mark.bothSides"));
    expect(page()).toContain(t("deals.mark.waitsYou"));
    expect(page()).toContain(t("deals.mark.waitsFirm"));
    expect(page()).toContain(t("deals.mark.markedByCouple", { date: "20 декември 2026\u00a0г." }));
    expect(page()).toContain(t("deals.mark.confirmedByFirm", { date: "21 декември 2026\u00a0г." }));
    expect(page()).toContain(t("deals.instalments.ownNotes"));
    expect(page()).not.toMatch(/платен[аио]?(?![а-я])|получено плащане/i);
  });

  it("двамата получават бутоните само там, където сървърът позволява", async () => {
    await showDeal();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    // По вноска 3 остава сума, по вноска 4 — не.
    expect(hrefs).toContain("/moyata-svatba/sdelki/2?promyana=suma-3");
    expect(hrefs).not.toContain("/moyata-svatba/sdelki/2?promyana=suma-4");
    // Отметката на фирмата се потвърждава, своята се връща; потвърдената — нищо.
    expect(hrefs).toContain("/moyata-svatba/sdelki/2?promyana=potvardi-32");
    expect(hrefs).toContain("/moyata-svatba/sdelki/2?iztrivane=33");
    expect(hrefs.join(" ")).not.toContain("31");
    expect(hrefs).toContain("/moyata-svatba/sdelki/2?promyana=otmyana");
  });

  const STEPS: Query[] = [
    { promyana: "suma-3" },
    { promyana: "potvardi-32" },
    { iztrivane: "33" },
    { promyana: "otmyana" },
  ];

  function expectReadOnly() {
    expect(document.querySelector("form")).toBeNull();
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).not.toMatch(/promyana|iztrivane/);
    }
  }

  it("пробният профил само гледа — и когато адресът иска стъпка", async () => {
    signedIn({ demo: true });
    for (const query of [{}, ...STEPS]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expectReadOnly();
    }
  });

  it("без потвърден имейл — бележката вместо форма", async () => {
    signedIn({ verified: false });
    for (const query of [{}, ...STEPS]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expectReadOnly();
      expect(screen.getByText(t("errors.emailNotVerified"))).toBeInTheDocument();
    }
  });

  it("отменена сделка казва кой, кога и защо и не предлага нищо — нито „чака“", async () => {
    api.getCoupleDeal.mockResolvedValue({ ok: true, data: CANCELLED });
    for (const query of [{}, ...STEPS]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expectReadOnly();
      expect(page()).toContain(t("deals.cancelled.byFirm", { date: "29 декември 2026\u00a0г." }));
      expect(page()).toContain("Имам операция.");
      expect(page()).not.toContain(t("deals.mark.waitsYou"));
      expect(page()).not.toContain(t("deals.mark.waitsFirm"));
      expect(page()).toContain(t("deals.mark.onlyFirm"));
      expect(page()).toContain(t("deals.mark.onlyCouple"));
    }
  });

  it("стъпка „Отбележете сума“: предлага остатъка и днешния ден", async () => {
    await showDeal({ promyana: "suma-3" });
    expect(screen.getByLabelText(new RegExp(t("deals.markStep.amount")))).toHaveValue("100");
    const date = screen.getByLabelText(new RegExp(t("deals.markStep.date")));
    expect(date).toHaveAttribute("type", "date");
    expect(date.getAttribute("max")).toBe(date.getAttribute("value"));
    expect(screen.getByRole("button", { name: t("deals.markStep.submit") })).toBeInTheDocument();
    const hidden = [...document.querySelectorAll<HTMLInputElement>('input[type="hidden"]')].map((i) => `${i.name}=${i.value}`);
    expect(hidden).toEqual(expect.arrayContaining(["wedding=7", "deal=2", "instalment=3"]));
  });

  it("вноска без остатък няма форма", async () => {
    await showDeal({ promyana: "suma-4" });
    expect(screen.getByText(t("deals.markStep.nothingLeft"))).toBeInTheDocument();
    expect(document.querySelector("form")).toBeNull();
  });

  it("стъпка, която вече не е възможна, показва картона", async () => {
    for (const query of [{ promyana: "potvardi-31" }, { promyana: "potvardi-33" }, { iztrivane: "32" }, { promyana: "suma-99" }]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expect(document.querySelector("form")).toBeNull();
      expect(screen.getByRole("heading", { name: t("deals.card.agreedTitle") })).toBeInTheDocument();
    }
  });

  it("потвърждаване и връщане — по едно изречение какво става", async () => {
    await showDeal({ promyana: "potvardi-32" });
    expect(screen.getByText(t("deals.confirmStep.line"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("deals.confirmStep.submit") })).toBeInTheDocument();
    document.body.innerHTML = "";
    await showDeal({ iztrivane: "33" });
    expect(screen.getByText(t("deals.takeBackStep.line"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("deals.takeBackStep.submit") })).toBeInTheDocument();
  });

  /** Накъде води бутонът, който само се връща, без да прави нищо. */
  const backLink = (name: string) => within(document.querySelector("form")!).getByRole("link", { name });

  it("потвърждаване: „Назад“, а не „Откажете“, и какво се прави при невярна сума", async () => {
    await showDeal({ promyana: "potvardi-32" });
    expect(backLink(t("common.back"))).toHaveAttribute("href", "/moyata-svatba/sdelki/2");
    expect(screen.queryByRole("link", { name: t("common.cancel") })).toBeNull();
    expect(page()).toContain(
      "Ако сумата не е вярна, не я потвърждавайте и се обадете на фирмата. Само тя може да върне отметката.",
    );
  });

  it("връщане: „Не, оставете я“", async () => {
    await showDeal({ iztrivane: "33" });
    expect(backLink("Не, оставете я")).toHaveAttribute("href", "/moyata-svatba/sdelki/2");
    expect(screen.queryByRole("link", { name: t("common.cancel") })).toBeNull();
    expect(page()).not.toContain("Ако сумата не е вярна");
  });

  const UNCONFIRMED =
    "Има непотвърдени отметки. След отмяната тук няма да можете да ги потвърдите или върнете — ако искате, направете го преди това.";

  it.each([
    ["чака двойката", [BY_FIRM], true],
    ["чака фирмата", [BY_COUPLE], true],
    ["всичко е от двете страни", [BOTH], false],
    ["няма отметки", [], false],
  ] as const)("отмяната предупреждава за непотвърдени отметки: %s", async (_name, marks, warned) => {
    api.getCoupleDeal.mockResolvedValue({
      ok: true,
      data: { ...DEAL, instalments: [{ ...DEAL.instalments[0]!, marks: [...marks] }] },
    });
    await showDeal({ promyana: "otmyana" });
    expect(screen.getByRole("button", { name: t("deals.cancel.submit") })).toBeInTheDocument();
    expect(screen.queryByText(UNCONFIRMED) !== null).toBe(warned);
  });

  it.each([
    ["обикновена фирма", true, false, "deals.cancel.letter"],
    ["писмата не са включени", false, false, "deals.cancel.noMail"],
    ["примерна фирма", true, true, "deals.cancel.demoFirm"],
  ] as const)("отмяната казва вярно какво научава фирмата: %s", async (_name, mail, demo, key) => {
    api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail });
    api.getBusiness.mockResolvedValue({ ok: true, data: { is_demo: demo } });
    await showDeal({ promyana: "otmyana" });
    expect(screen.getByText(t(key))).toBeInTheDocument();
    expect(screen.getByText(t("deals.cancel.money"))).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeRequired();
    expect(screen.getByRole("button", { name: t("deals.cancel.submit") })).toBeInTheDocument();
  });

  it("бележката „готово“ идва от адреса; непознат код не показва нищо", async () => {
    await showDeal({ gotovo: "otbelyazano" });
    expect(screen.getByText(t("deals.done.marked"))).toBeInTheDocument();
    document.body.innerHTML = "";
    await showDeal({ gotovo: "constructor" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("скритата сделка носи знака", async () => {
    api.getCoupleDeal.mockResolvedValue({ ok: true, data: { ...DEAL, hidden_from_partner: true } });
    await showDeal();
    expect(screen.getByText(t("deals.hidden"))).toBeInTheDocument();
  });

  it("чужда, липсваща и скрита от другия сделка: „Няма такава страница“", async () => {
    signedIn({ weddings: [meWedding(7, "partner"), meWedding(8), meWedding(9, "helper")] });
    api.getCoupleDeal.mockResolvedValue(NOT_FOUND);
    await expect(CoupleDealScreen({ rawDeal: "2", query: {} })).rejects.toThrow("not-found");
    // Питат се само сватбите, в които човекът е един от двамата.
    expect(api.getCoupleDeal.mock.calls.map((call) => call[1])).toEqual([7, 8]);
    await expect(CoupleDealScreen({ rawDeal: "abc", query: {} })).rejects.toThrow("not-found");
  });

  it("сделката се намира и когато е от друга негова сватба", async () => {
    signedIn({ weddings: [meWedding(7), meWedding(8)] });
    api.getCoupleDeal.mockImplementation(async (_token: string, wedding: number) =>
      wedding === 8 ? { ok: true, data: DEAL } : NOT_FOUND,
    );
    await showDeal({ promyana: "suma-3" });
    expect(document.querySelector<HTMLInputElement>('input[name="wedding"]')?.value).toBe("8");
  });

  it("сървърът не отговаря — „Опитайте пак“, не „Няма такава страница“", async () => {
    api.getCoupleDeal.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await showDeal();
    expect(screen.getByRole("alert")).toHaveTextContent(t("deals.card.failed"));
    expect(navigation.notFound).not.toHaveBeenCalled();
  });
});
