import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { DealMark, DealVersion, FirmDeal, FirmDealRow } from "@/lib/api/deals";
import type { MeBusiness } from "@/lib/api/types";
import type { Session } from "@/lib/session";

// Екраните на сделките на фирмата: какво се вижда, кой може да пише и какво не се казва.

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
const api = vi.hoisted(() => ({ listFirmDeals: vi.fn(), getFirmDeal: vi.fn(), getSiteStatus: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./firm/actions", () => ({
  markFirmSumAction: vi.fn(),
  confirmFirmMarkAction: vi.fn(),
  takeBackFirmMarkAction: vi.fn(),
  cancelFirmDealAction: vi.fn(),
}));

import { FirmDealScreen } from "./firm/FirmDealScreen";
import { FirmDealsScreen } from "./firm/FirmDealsScreen";
import type { Query } from "./shared/steps";

const NBSP = "\u00a0";

function meFirm(category = "photo", status: MeBusiness["status"] = "approved", isListed = status === "approved"): MeBusiness {
  return {
    id: 5,
    name: "Студио Светлина",
    category,
    status,
    my_role: "owner",
    is_listed: isListed,
    entitlements: [],
    features: {},
    modules: [],
  };
}

function signedIn({ demo = false, verified = true, firm = meFirm() } = {}) {
  session.requireUser.mockResolvedValue({
    user: { email_verified: verified },
    weddings: [],
    businesses: [firm],
    plan: null,
    kind: "business",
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
const BY_COUPLE: DealMark = { ...BY_FIRM, id: 33, couple_marked_at: "2026-12-27T10:00:00Z", firm_marked_at: null };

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
        cancellation_terms: "",
      },
      seller: { name: "Студио Светлина", kind: "photo", city: "София", address: "", phone: "0888", website: "" },
    },
    hash: `hash-${number}`,
    terms_version: 1,
    accepted_at: "2026-12-29T09:00:00Z",
  };
}

const ROW: FirmDealRow = {
  id: 2,
  category: "photo",
  stage: "agreed",
  created_at: "2026-12-29T09:00:00Z",
  version_number: 1,
  final_price: "1600.00",
  currency: "EUR",
  performance_date: "2027-07-17",
  inquiry: 11,
  event_date: "2027-07-16",
  city: { slug: "sofia", name: "София" },
  waiting_marks: 0,
};

const DEAL: FirmDeal = {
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

const CANCELLED: FirmDeal = {
  ...DEAL,
  stage: "cancelled",
  cancellation: { side: "couple", reason: "Отлагаме сватбата.", at: "2026-12-29T12:00:00Z" },
};

const page_ = (results: FirmDealRow[], count = results.length) => ({
  ok: true as const,
  data: { count, next: null, previous: null, results },
});
const NOT_FOUND = { ok: false as const, status: 404 };

beforeEach(() => {
  vi.clearAllMocks();
  signedIn();
  session.getAccessToken.mockResolvedValue("at");
  api.listFirmDeals.mockResolvedValue(page_([ROW]));
  api.getFirmDeal.mockResolvedValue({ ok: true, data: DEAL });
  api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: true });
});

const showList = async (query: Query = {}, rawFirm = "5") => render(await FirmDealsScreen({ rawFirm, query }));
const showDeal = async (query: Query = {}, rawDeal = "2") => render(await FirmDealScreen({ rawFirm: "5", rawDeal, query }));

/** Всичко, което човек чете на екрана. */
const page = () => document.body.textContent ?? "";
const hrefs = () => screen.queryAllByRole("link").map((link) => link.getAttribute("href"));
const cards = () => screen.getAllByRole("listitem");

describe("„Сделки“ на фирмата — списъкът", () => {
  it("денят и градът на сватбата, цената и датата на изпълнение — както ги дава сървърът", async () => {
    await showList();
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Сватба на 16 юли 2027 г.");
    expect(page()).toContain("София");
    expect(page()).toContain(`1${NBSP}600${NBSP}€`);
    expect(page()).toContain("17 юли 2027\u00a0г.");
    expect(page()).toContain(t("deals.stage.agreed"));
    expect(page()).toContain(t("kinds.photo"));
    expect(api.listFirmDeals).toHaveBeenCalledWith("at", 5, 1);
  });

  it("без ден и град го казва, вместо да гадае", async () => {
    api.listFirmDeals.mockResolvedValue(page_([{ ...ROW, event_date: null, city: null, inquiry: null }]));
    await showList();
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(t("deals.firm.weddingNoDate"));
    expect(page()).toContain(t("deals.firm.noCity"));
  });

  it("две сделки за една сватба са два обикновени реда — без нито дума защо", async () => {
    api.listFirmDeals.mockResolvedValue(page_([{ ...ROW, id: 3, final_price: "250.00", inquiry: 12 }, ROW]));
    await showList();
    expect(cards()).toHaveLength(2);
    expect(hrefs().filter((href) => href?.includes("sdelki/"))).toEqual(["/moyata-firma/5/sdelki/3", "/moyata-firma/5/sdelki/2"]);
    expect(page()).not.toMatch(/скрит|изненад|двамата|партньор/i);
    expect(cards()[0]!.textContent?.replace(`250`, `1${NBSP}600`)).toBe(cards()[1]!.textContent);
  });

  it("чакащата отметка на двойката личи; в отменена сделка — не", async () => {
    api.listFirmDeals.mockResolvedValue(
      page_([
        { ...ROW, id: 3, waiting_marks: 1 },
        { ...ROW, id: 4, waiting_marks: 2 },
        { ...ROW, id: 6, waiting_marks: 1, stage: "cancelled" },
        { ...ROW, id: 7, waiting_marks: undefined },
      ]),
    );
    await showList();
    const rows = cards();
    expect(rows[0]).toHaveTextContent(tn("deals.firm.waiting", 1));
    expect(rows[1]).toHaveTextContent("2 отметки на двойката чакат вашето потвърждение.");
    for (const row of rows.slice(2)) expect(within(row).queryByText(/чака(т)? вашето потвърждение/)).toBeNull();
  });

  it("отменената обновявана сделка не казва коя версия е сега", async () => {
    api.listFirmDeals.mockResolvedValue(page_([{ ...ROW, version_number: 2, stage: "cancelled" }]));
    await showList();
    expect(page()).toContain("последната приета е версия 2.");
    expect(page()).not.toContain("сега е версия");
  });

  it("обновяваната сделка го казва тихо; връзките не се теглят предварително", async () => {
    api.listFirmDeals.mockResolvedValue(page_([{ ...ROW, version_number: 3 }]));
    await showList();
    expect(page()).toContain(t("deals.list.version", { number: 3 }));
    for (const link of screen.getAllByRole("link")) expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("празен списък казва как се стига до сделка", async () => {
    api.listFirmDeals.mockResolvedValue(page_([]));
    await showList();
    expect(screen.getByText(t("deals.firm.emptyTitle"))).toBeInTheDocument();
    expect(page()).toContain("двойка приеме ваша оферта");
    expect(screen.getByRole("link", { name: t("deals.firm.received") })).toHaveAttribute("href", "/moyata-firma/5/zapitvania");
    expect(screen.queryByText(t("deals.firm.demo"))).toBeNull();
  });

  it("пробният профил казва защо няма истински двойки", async () => {
    signedIn({ demo: true, firm: meFirm("venue") });
    api.listFirmDeals.mockResolvedValue(page_([]));
    await showList();
    expect(screen.getByText(t("deals.firm.demo"))).toBeInTheDocument();
    expect(screen.getByText(t("states.demoMark"))).toBeInTheDocument();
  });

  it("фирма, която двойките не виждат, пази списъка си и го казва", async () => {
    for (const status of ["pending", "returned", "hidden"] as const) {
      document.body.innerHTML = "";
      signedIn({ firm: meFirm("photo", status) });
      await showList();
      expect(screen.getByText(t("deals.firm.notListed"))).toBeInTheDocument();
      expect(cards()).toHaveLength(1);
    }
  });

  it("много сделки — по страници; номер след последната връща към първата", async () => {
    api.listFirmDeals.mockResolvedValue(page_([ROW], 45));
    await showList({ page: "2" });
    expect(api.listFirmDeals).toHaveBeenCalledWith("at", 5, 2);
    expect(hrefs()).toContain("/moyata-firma/5/sdelki?page=3");
    api.listFirmDeals.mockResolvedValue(NOT_FOUND);
    await expect(showList({ page: "9" })).rejects.toThrow("redirect:/moyata-firma/5/sdelki");
  });

  it("чужда и липсваща фирма: „Няма такава страница“, без да се пита за сделки", async () => {
    for (const raw of ["6", "abc", "0"]) await expect(showList({}, raw)).rejects.toThrow("not-found");
    expect(api.listFirmDeals).not.toHaveBeenCalled();
  });

  it("отказ за списъка е обяснен, а не празен екран", async () => {
    api.listFirmDeals.mockResolvedValue({ ok: false, status: 500 });
    await showList();
    expect(screen.getByRole("alert")).toHaveTextContent(t("deals.list.failed"));
  });
});

describe("картонът на фирмата", () => {
  it("същият заключен текст, с думите на фирмата", async () => {
    api.getFirmDeal.mockResolvedValue({
      ok: true,
      data: { ...DEAL, version: version(2, "1600.00"), earlier_versions: [version(1, "1400.00")] },
    });
    await showDeal();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Сватба на 16 юли 2027 г.");
    expect(page()).toContain("Осем часа снимане, версия 2.");
    expect(page()).toContain(t("deals.firm.earlierLead"));
    expect(page()).not.toContain(t("deals.earlier.lead"));
    expect(document.querySelectorAll('section[aria-labelledby="earlier-title"] > details')).toHaveLength(1);
    expect(page()).toContain(t("deals.mark.waitsYou"));
    expect(page()).toContain(t("deals.mark.waitsCouple"));
    expect(page()).not.toContain(t("deals.mark.waitsFirm"));
    expect(page()).not.toContain(t("deals.hidden"));
    expect(page()).not.toMatch(/платен[аио]?(?![а-я])|получено плащане/i);
  });

  it("фирмата потвърждава отметката на двойката и връща само своята", async () => {
    await showDeal();
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?promyana=suma-3");
    expect(hrefs()).not.toContain("/moyata-firma/5/sdelki/2?promyana=suma-4");
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?promyana=potvardi-33");
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?iztrivane=32");
    expect(hrefs().join(" ")).not.toContain("31");
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?promyana=otmyana");
  });

  const STEPS: Query[] = [{ promyana: "suma-3" }, { promyana: "potvardi-33" }, { iztrivane: "32" }, { promyana: "otmyana" }];

  function expectReadOnly() {
    expect(document.querySelector("form")).toBeNull();
    for (const href of hrefs()) expect(href).not.toMatch(/promyana|iztrivane/);
  }

  it("пробният профил само гледа — и когато адресът иска стъпка", async () => {
    signedIn({ demo: true, firm: meFirm("venue") });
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

  it("отменена сделка: кой, кога и защо, без форми", async () => {
    api.getFirmDeal.mockResolvedValue({ ok: true, data: CANCELLED });
    for (const query of [{}, ...STEPS]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expectReadOnly();
      expect(page()).toContain(t("deals.cancelled.byCouple", { date: "29 декември 2026\u00a0г." }));
      expect(page()).toContain("Отлагаме сватбата.");
      expect(page()).not.toContain(t("deals.mark.waitsYou"));
    }
  });

  // Сървърът позволява на управляващия всичко по сделките и когато фирмата не се вижда.
  it.each(["pending", "returned", "hidden"] as const)("фирма, която не се вижда (%s), пак има стъпките", async (status) => {
    signedIn({ firm: meFirm("photo", status) });
    await showDeal();
    expect(screen.getByText(t("deals.firm.notListed"))).toBeInTheDocument();
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?promyana=otmyana");
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?promyana=potvardi-33");
  });

  it("стъпките носят номерата на фирмата и сделката и думите на фирмата", async () => {
    await showDeal({ promyana: "suma-3" });
    const hidden = [...document.querySelectorAll<HTMLInputElement>('input[type="hidden"]')].map((i) => `${i.name}=${i.value}`);
    expect(hidden).toEqual(expect.arrayContaining(["business=5", "deal=2", "instalment=3"]));
    expect(screen.getByLabelText(new RegExp(t("deals.markStep.amount")))).toHaveValue("100");
    expect(page()).toContain(t("deals.firm.markLead", { kind: t("deals.instalments.kinds.deposit") }));
    expect(page()).toContain(t("deals.firm.noteHint"));
    document.body.innerHTML = "";
    await showDeal({ promyana: "potvardi-33" });
    expect(screen.getByText(t("deals.firm.notTrue"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("deals.confirmStep.submit") })).toBeInTheDocument();
    document.body.innerHTML = "";
    await showDeal({ iztrivane: "32" });
    expect(screen.getByRole("button", { name: t("deals.takeBackStep.submit") })).toBeInTheDocument();
  });

  it("стъпка, която не е за фирмата, показва картона", async () => {
    for (const query of [{ promyana: "potvardi-32" }, { iztrivane: "33" }, { iztrivane: "31" }, { promyana: "suma-99" }]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expect(document.querySelector("form")).toBeNull();
      expect(screen.getByRole("heading", { name: t("deals.card.agreedTitle") })).toBeInTheDocument();
    }
  });

  it("отмяната казва истината: писмо, без пари, другите оферти остават, задължителна причина", async () => {
    await showDeal({ promyana: "otmyana" });
    expect(screen.getByText(t("deals.firm.cancel.letter"))).toBeInTheDocument();
    expect(screen.getByText(t("deals.firm.cancel.money"))).toBeInTheDocument();
    expect(screen.getByText(t("deals.firm.cancel.otherOffers"))).toBeInTheDocument();
    expect(screen.getByText(t("deals.cancel.unconfirmed"))).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeRequired();
    expect(screen.getByRole("button", { name: t("deals.cancel.submit") })).toBeInTheDocument();
    expect(page()).toContain(t("deals.firm.cancel.reasonHint"));
    expect(page()).not.toContain("Задачите и разходите");
  });

  it.each([
    ["писмата не са включени", false, 11, "deals.firm.cancel.noMail"],
    ["запитването вече го няма", true, null, "deals.firm.cancel.gone"],
  ] as const)("писмо не се обещава, когато %s", async (_name, mail, inquiry, key) => {
    api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail });
    api.getFirmDeal.mockResolvedValue({ ok: true, data: { ...DEAL, inquiry } });
    await showDeal({ promyana: "otmyana" });
    expect(screen.getByText(t(key))).toBeInTheDocument();
    expect(screen.queryByText(t("deals.firm.cancel.letter"))).toBeNull();
  });

  it("бележката след отбелязване назовава двойката", async () => {
    await showDeal({ gotovo: "otbelyazano" });
    expect(screen.getByText(t("deals.firm.marked"))).toBeInTheDocument();
    expect(screen.queryByText(t("deals.done.marked"))).toBeNull();
    document.body.innerHTML = "";
    await showDeal({ gotovo: "potvardeno" });
    expect(screen.getByText(t("deals.done.confirmed"))).toBeInTheDocument();
  });

  it("запитването го няма (изтрита сватба): не се обещава, че двойката ще види или потвърди", async () => {
    api.getFirmDeal.mockResolvedValue({ ok: true, data: { ...DEAL, inquiry: null, event_date: null, city: null } });
    const promise = /чака двойката|двойката я (вижда|потвърди)/i;
    for (const query of [{}, { gotovo: "otbelyazano" }, { promyana: "suma-3" }, { iztrivane: "32" }, { promyana: "otmyana" }]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expect(page()).not.toMatch(promise);
    }

    document.body.innerHTML = "";
    await showDeal({ gotovo: "otbelyazano" });
    expect(screen.getByText(t("deals.firm.gone"))).toBeInTheDocument();
    expect(screen.getByText(t("deals.firm.markedGone"))).toBeInTheDocument();
    expect(screen.getByText(t("deals.mark.onlyFirm"))).toBeInTheDocument();
    // Отметката на двойката още чака фирмата и тя може да я потвърди.
    expect(screen.getByText(t("deals.mark.waitsYou"))).toBeInTheDocument();
    expect(hrefs()).toContain("/moyata-firma/5/sdelki/2?promyana=potvardi-33");

    document.body.innerHTML = "";
    await showDeal({ promyana: "suma-3" });
    expect(screen.getByText(t("deals.firm.gone"))).toBeInTheDocument();
    expect(page()).toContain(t("deals.firm.markLeadGone", { kind: t("deals.instalments.kinds.deposit") }));

    document.body.innerHTML = "";
    await showDeal({ promyana: "potvardi-33" });
    expect(screen.getByText(t("deals.firm.notTrueGone"))).toBeInTheDocument();
    expect(page()).not.toContain("уточнете с двойката");
  });

  it("отменена сделка без запитване: казано е защо липсват данни — и на картона, и в списъка", async () => {
    const lost = { ...DEAL, inquiry: null, event_date: null, city: null, stage: "cancelled" as const };
    api.getFirmDeal.mockResolvedValue({
      ok: true,
      data: { ...lost, cancellation: { side: "firm", reason: "Болен съм.", at: "2026-12-29T12:00:00Z" } },
    });
    await showDeal();
    expect(screen.getByText(t("deals.firm.goneData"))).toBeInTheDocument();
    expect(screen.queryByText(t("deals.firm.gone"))).toBeNull();
    expect(page()).not.toContain("важи сега");
    document.body.innerHTML = "";
    api.listFirmDeals.mockResolvedValue(page_([lost, ROW]));
    await showList();
    expect(screen.getAllByText(t("deals.firm.goneData"))).toHaveLength(1);
    expect(cards()[0]).toHaveTextContent(t("deals.firm.goneData"));
  });

  it("запитването го има — без тази бележка", async () => {
    for (const query of [{}, { promyana: "suma-3" }]) {
      document.body.innerHTML = "";
      await showDeal(query);
      expect(screen.queryByText(t("deals.firm.gone"))).toBeNull();
    }
  });

  it("картонът води към разговора, от който е сделката", async () => {
    await showDeal();
    const talk = screen.getByRole("link", { name: t("deals.firm.talk") });
    expect(talk).toHaveAttribute("href", "/moyata-firma/5/zapitvania/11");
    expect(talk).toHaveAttribute("data-prefetch", "false");
  });

  it("без запитване няма връзка към разговор", async () => {
    api.getFirmDeal.mockResolvedValue({ ok: true, data: { ...DEAL, inquiry: null } });
    await showDeal();
    expect(screen.queryByRole("link", { name: t("deals.firm.talk") })).toBeNull();
    expect(hrefs().some((href) => href?.includes("zapitvania"))).toBe(false);
  });

  it("при отмяната другите оферти се намират в получените запитвания", async () => {
    await showDeal({ promyana: "otmyana" });
    expect(screen.getByRole("link", { name: t("deals.firm.received") })).toHaveAttribute("href", "/moyata-firma/5/zapitvania");
    document.body.innerHTML = "";
    await showDeal({ promyana: "suma-3" });
    expect(screen.queryByRole("link", { name: t("deals.firm.received") })).toBeNull();
  });

  it("чужда, липсваща и сгрешен номер: „Няма такава страница“", async () => {
    api.getFirmDeal.mockResolvedValue(NOT_FOUND);
    await expect(showDeal()).rejects.toThrow("not-found");
    await expect(showDeal({}, "abc")).rejects.toThrow("not-found");
    await expect(FirmDealScreen({ rawFirm: "6", rawDeal: "2", query: {} })).rejects.toThrow("not-found");
  });

  it("сървърът не отговаря — „Опитайте пак“, не „Няма такава страница“", async () => {
    api.getFirmDeal.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await showDeal();
    expect(screen.getByRole("alert")).toHaveTextContent(t("deals.card.failed"));
    expect(navigation.notFound).not.toHaveBeenCalled();
  });
});
