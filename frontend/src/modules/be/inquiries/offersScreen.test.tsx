import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dictionary, t, tn } from "@/i18n";
import type { InquiryDetail, InquiryOffer, InquiryRecipient } from "@/lib/api/inquiries";
import type { MeWedding, WeddingRight } from "@/lib/api/types";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({
  getInquiry: vi.fn(),
  getBusiness: vi.fn(),
  getInquiryTask: vi.fn(),
  getSiteStatus: vi.fn(),
  listDealsForOffers: vi.fn(),
  listCoupleDeals: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ acceptOfferAction: vi.fn(), declineOfferAction: vi.fn() }));

import { OffersScreen } from "./OffersScreen";

const wedding = (over: Partial<MeWedding> = {}): MeWedding => ({
  id: 4,
  title: "Мария и Иван",
  date: "2099-09-04",
  my_role: "owner",
  rights: ["inquiries:read", "inquiries:write"] as WeddingRight[],
  plan: { code: null, state: "none", valid_until: null },
  features: {},
  ...over,
});

function signedIn(over: Partial<Session> = {}, verified = true): Session {
  return {
    user: { email_verified: verified } as Session["user"],
    weddings: [wedding()],
    businesses: [],
    plan: null,
    kind: "personal",
    isDemo: false,
    ...over,
  };
}

const OFFER: InquiryOffer = {
  id: 9,
  status: "sent",
  included: "Осем часа снимане.",
  final_price: "1200.00",
  deposit_amount: "300.00",
  currency: "EUR",
  performance_date: "2099-09-04",
  valid_until: "2099-08-01",
  withdrawal_note: "Без неустойка до 30 дни.",
  message: "Очакваме ви.",
  sent_at: "2026-12-02T09:00:00Z",
  decided_at: null,
  is_expired: false,
};

function recipient(id: number, name: string, over: Partial<InquiryRecipient> = {}): InquiryRecipient {
  return {
    id,
    business: { id: id + 100, name },
    status: "offer",
    first_reply_at: null,
    created_at: "2026-12-01T10:00:00Z",
    messages: [],
    offers: [],
    ...over,
  };
}

const INQUIRY: InquiryDetail = {
  id: 8,
  category: "photo",
  message: "Търсим фотограф.",
  event_date: "2099-09-04",
  guests_count: 120,
  task: null,
  is_open: true,
  created_at: "2026-12-01T10:00:00Z",
  recipients: [
    recipient(21, "Кадър", { offers: [OFFER] }),
    recipient(22, "Светлина", {
      offers: [{ ...OFFER, id: 10, final_price: "900.00", deposit_amount: "0.00", message: "" }],
    }),
    recipient(23, "Залезът", { offers: [{ ...OFFER, id: 11, is_expired: true, valid_until: "2026-12-10" }] }),
    recipient(24, "Изгревът", { status: "answered", offers: [{ ...OFFER, id: 12, status: "withdrawn" }] }),
    recipient(25, "Мълчаливите", { status: "seen" }),
    recipient(26, "Заетите", { status: "declined" }),
  ],
};

const withRecipients = (...recipients: InquiryRecipient[]) =>
  api.getInquiry.mockResolvedValue({ ok: true, data: { ...INQUIRY, recipients } });

beforeEach(() => {
  vi.clearAllMocks();
  session.requireUser.mockResolvedValue(signedIn());
  session.getAccessToken.mockResolvedValue("token");
  api.getBusiness.mockImplementation(async (id: number) => ({
    ok: true,
    data: { is_demo: id === 122, city: { name: "София" } },
  }));
  api.getInquiry.mockResolvedValue({ ok: true, data: INQUIRY });
  api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: true });
  api.getInquiryTask.mockResolvedValue({ ok: true, data: { id: 7, title: "Фотограф", is_private: false, business: null } });
  api.listDealsForOffers.mockResolvedValue({ ok: true, data: page([]) });
  api.listCoupleDeals.mockResolvedValue({ ok: true, data: [] });
});

const page = (results: unknown[], next: string | null = null) => ({ count: results.length, next, previous: null, results });
const deal = (business: number, name: string, over: Record<string, unknown> = {}) => ({
  id: business,
  category: "photo",
  stage: "agreed",
  business: { id: business, name },
  ...over,
});
const taskOn = (business: number | null) =>
  api.getInquiryTask.mockResolvedValue({ ok: true, data: { id: 7, title: "Фотограф", is_private: false, business } });
/** Кадър е приета, Светлина още чака; запитването е от задача. */
const secondAcceptance = () =>
  api.getInquiry.mockResolvedValue({
    ok: true,
    data: {
      ...INQUIRY,
      task: 7,
      recipients: [
        recipient(21, "Кадър", { status: "accepted", offers: [{ ...OFFER, status: "accepted" }] }),
        recipient(22, "Светлина", { offers: [{ ...OFFER, id: 10 }] }),
      ],
    },
  });

const open = async (query: Record<string, string> = {}, rawInquiry = "8") =>
  render(await OffersScreen({ rawInquiry, query }));
const cards = () => within(screen.getByRole("list", { name: t("inquiries.compare.list") })).getAllByRole("listitem");
const card = (name: string) => cards().find((item) => within(item).queryByRole("heading", { name }))!;
const actions = (node: HTMLElement) => within(node).queryAllByRole("link", { name: /^(Приемете|Откажете)/ });

describe("офертите една до друга", () => {
  it("всяка карта има едни и същи неща в един и същ ред; неподаденото се казва", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`Оферти · ${dictionary.kinds.photo}`);
    // Датата свършва с „ч.“ — след нея не идва втора точка.
    expect(document.body).not.toHaveTextContent("..");
    const terms = cards().map((item) => within(item).getAllByRole("term").map((term) => term.textContent));
    expect(terms[0]).toEqual([
      "Крайна цена",
      "Капаро",
      "Дата на изпълнение",
      "Валидна до",
      "Какво включва",
      "Условия за отказ",
      "Бележка от фирмата",
      "Изпратена на",
    ]);
    for (const row of terms) expect(row).toEqual(terms[0]);
    for (const value of cards().flatMap((item) => within(item).getAllByRole("definition"))) {
      expect(value.textContent).not.toBe("");
    }
    const second = card("Светлина");
    expect(second).toHaveTextContent("900 €");
    expect(second).toHaveTextContent("0 €");
    expect(second).toHaveTextContent("не е посочено");
    expect(card("Кадър")).toHaveTextContent("1 200 €");
    expect(card("Кадър")).toHaveTextContent(/1 август 2099 г\. \(остават .+ дни\)/);
    expect(within(second).getByText(t("states.demoMark"))).toBeInTheDocument();
  });

  it("чакащите имат два бутона към отделните стъпки; изтеклата и оттеглената са затворени с причина", async () => {
    await open();
    expect(actions(card("Кадър")).map((link) => link.getAttribute("href"))).toEqual([
      "/moyata-svatba/zapitvania/8/oferti?priemane=9",
      "/moyata-svatba/zapitvania/8/oferti?otkaz=9",
    ]);
    expect(within(card("Кадър")).getByRole("link", { name: "Приемете офертата на Кадър" })).toHaveAttribute(
      "data-prefetch",
      "false",
    );
    expect(card("Залезът")).toHaveTextContent("Затворена: срокът ѝ изтече на 10 декември 2026 г.");
    expect(card("Изгревът")).toHaveTextContent("Затворена: фирмата я оттегли.");
    expect(actions(card("Залезът"))).toHaveLength(0);
    expect(actions(card("Изгревът"))).toHaveLength(0);
    expect(screen.getByText("Още не са изпратили оферта: Мълчаливите.")).toBeInTheDocument();
    expect(screen.getByText("Отказали запитването: Заетите.")).toBeInTheDocument();
    expect(screen.queryByText(/платено/i)).toBeNull();
  });

  it("скрита вече фирма: без приемане и без връзка към страницата, отказът остава", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 404 });
    withRecipients(recipient(21, "Кадър", { offers: [OFFER] }));
    await open();
    expect(card("Кадър")).toHaveTextContent(t("inquiries.compare.reason.unavailable"));
    expect(within(card("Кадър")).queryByRole("link", { name: "Кадър" })).toBeNull();
    expect(actions(card("Кадър")).map((link) => link.textContent)).toEqual(["Откажете офертата"]);
  });

  it("другият от двойката вижда същото и със същите действия", async () => {
    session.requireUser.mockResolvedValue(signedIn({ weddings: [wedding({ my_role: "partner" })] }));
    await open();
    expect(actions(card("Кадър"))).toHaveLength(2);
  });

  it("пробният профил и непотвърденият имейл гледат без бутони и знаят защо — и по адрес на стъпка", async () => {
    for (const [current, note] of [
      [signedIn({ isDemo: true }), t("inquiries.compare.demo")],
      [signedIn({}, false), t("inquiries.compare.unverified")],
    ] as const) {
      session.requireUser.mockResolvedValue(current);
      for (const query of [{}, { priemane: "9" }] as Array<Record<string, string>>) {
        const view = await open(query);
        expect(screen.getByText(note)).toBeInTheDocument();
        expect(screen.queryByRole("button")).toBeNull();
        expect(actions(document.body)).toHaveLength(0);
        view.unmount();
      }
    }
  });

  it("помощникът не вижда оферти и сървърът не се пита", async () => {
    session.requireUser.mockResolvedValue(
      signedIn({ weddings: [wedding({ my_role: "helper", rights: ["tasks:read"] as WeddingRight[] })] }),
    );
    await open({ priemane: "9" });
    expect(screen.getByRole("status")).toHaveTextContent(t("inquiries.list.helper"));
    expect(api.getInquiry).not.toHaveBeenCalled();
    expect(screen.queryByText("1 200 €")).toBeNull();
  });

  it("чуждо, липсващо или по скрита задача — „Няма такава страница“", async () => {
    api.getInquiry.mockResolvedValue({ ok: false, status: 404 });
    await expect(open()).rejects.toThrow("not-found");
    await expect(open({}, "abc")).rejects.toThrow("not-found");
  });

  it("без нито една оферта — обяснение и път обратно", async () => {
    withRecipients(recipient(25, "Мълчаливите", { status: "seen" }));
    await open();
    expect(screen.getByText(t("inquiries.compare.empty.title"))).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: t("inquiries.compare.back") })[0]).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/8",
    );
  });

  it("„готово“ стои само когато офертата наистина е приета", async () => {
    const view = await open({ gotovo: "prieta", oferta: "9" });
    expect(screen.queryByText("Имате сделка с Кадър.")).toBeNull();
    view.unmount();
    withRecipients(
      recipient(21, "Кадър", {
        status: "accepted",
        offers: [{ ...OFFER, status: "accepted", decided_at: "2026-12-20T10:00:00Z" }],
      }),
    );
    await open({ gotovo: "prieta", oferta: "9" });
    expect(screen.getByRole("status")).toHaveTextContent("Имате сделка с Кадър.");
    expect(screen.getByRole("status")).toHaveTextContent(t("inquiries.compare.done.acceptedNext"));
    expect(document.body).not.toHaveTextContent("предстои");
    expect(card("Кадър")).toHaveTextContent("Приехте я на 20 декември 2026 г. и по нея се направи сделка.");
    expect(actions(card("Кадър"))).toHaveLength(0);
  });

  it("приета оферта води към сделката си — и в бележката, и в картата ѝ", async () => {
    withRecipients(recipient(21, "Кадър", { status: "accepted", offers: [{ ...OFFER, status: "accepted" }] }));
    api.listCoupleDeals.mockResolvedValue({
      ok: true,
      data: [
        { id: 30, inquiry: 5, business: { id: 121, name: "Кадър" } },
        { id: 31, inquiry: 8, business: { id: 121, name: "Кадър" } },
      ],
    });
    await open({ gotovo: "prieta", oferta: "9" });
    const links = screen.getAllByRole("link", { name: `${t("inquiries.offer.toDeal")} — Кадър` });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/moyata-svatba/sdelki/31", "/moyata-svatba/sdelki/31"]);
    expect(api.listCoupleDeals).toHaveBeenCalledWith("token", 4);
  });

  it("отменена сделка и заменена оферта: казано е какво е станало, а не „по нея се направи сделка“", async () => {
    const accepted = { ...OFFER, status: "accepted" as const, decided_at: "2026-12-20T10:00:00Z" };
    withRecipients(
      recipient(21, "Кадър", {
        status: "offer",
        offers: [{ ...OFFER, id: 10, sent_at: "2026-12-21T09:00:00Z" }, accepted],
        deal_cancelled: true,
      }),
      recipient(22, "Светлина", { status: "accepted", offers: [{ ...accepted, id: 11 }], deal_replaced: true }),
    );
    const view = await open();
    const [waiting, cancelled, replaced] = cards();
    expect(waiting).toHaveTextContent(t("inquiries.compare.reason.dealOver"));
    expect(actions(waiting!).map((link) => link.textContent)).toEqual(["Откажете офертата"]);
    expect(cancelled).toHaveTextContent("Сделката е отменена");
    expect(cancelled).toHaveTextContent("Приехте я на 20 декември 2026 г., но сделката после е отменена.");
    expect(replaced).toHaveTextContent("Заменена");
    expect(replaced).toHaveTextContent("Приехте я на 20 декември 2026 г., но по-нова приета оферта я замени.");
    expect(document.body).not.toHaveTextContent("по нея се направи сделка");
    for (const item of [cancelled!, replaced!]) {
      expect(within(item).getByRole("link", { name: /^Към „Сделки“/ })).toBeInTheDocument();
    }
    view.unmount();
    // Приемането не се отваря и по адрес, а при отказ не се твърди, че приетата е в сила.
    const step = await open({ priemane: "10" });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(t("inquiries.compare.notAcceptable"))).toBeInTheDocument();
    step.unmount();
    await open({ otkaz: "10" });
    expect(screen.getByText(t("inquiries.compare.declineStep.closed"))).toBeInTheDocument();
    expect(screen.queryByText(t("inquiries.compare.declineStep.kept"))).toBeNull();
  });

  it.each([
    ["сделките не се прочетоха", { ok: false, status: 0 }],
    ["сделката вече е от друго запитване", { ok: true, data: [{ id: 30, inquiry: 5, business: { id: 121, name: "Кадър" } }] }],
  ])("%s — връзката е към списъка „Сделки“", async (_name, answer) => {
    withRecipients(recipient(21, "Кадър", { status: "accepted", offers: [{ ...OFFER, status: "accepted" }] }));
    api.listCoupleDeals.mockResolvedValue(answer);
    await open();
    expect(screen.getByRole("link", { name: `${t("inquiries.offer.toDeals")} — Кадър` })).toHaveAttribute(
      "href",
      "/moyata-svatba/sdelki",
    );
  });

  it("без приета оферта сделките не се четат и връзка няма", async () => {
    await open();
    expect(api.listCoupleDeals).not.toHaveBeenCalled();
    expect(document.querySelector('a[href*="sdelki"]')).toBeNull();
  });

  it("отказът на сървъра се казва над офертите; непознат код не се показва", async () => {
    const view = await open({ greshka: "offer_expired" });
    expect(screen.getByRole("alert")).toHaveTextContent(t("inquiries.compare.refusals.offer_expired"));
    view.unmount();
    await open({ greshka: "offer_hacked" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("отделните стъпки", () => {
  const sentences = () => screen.getAllByRole("listitem").map((item) => item.textContent);

  it("приемане: какво се заключва, какво ще стане и едно главно действие", async () => {
    api.getInquiry.mockResolvedValue({ ok: true, data: { ...INQUIRY, task: 7 } });
    await open({ priemane: "9" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Приемате ли офертата на Кадър?");
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Крайна цена",
      "Капаро",
      "Дата на изпълнение",
      "Какво включва",
      "Условия за отказ",
    ]);
    expect(sentences()).toEqual([
      t("inquiries.compare.acceptStep.deal", { name: "Кадър" }),
      t("inquiries.compare.acceptStep.money"),
      "Кадър получава писмо, че сте приели офертата.",
      t("inquiries.compare.acceptStep.task", { title: "Фотограф" }),
      t("inquiries.compare.acceptStep.budget"),
      // Само чакащата оферта на друга фирма; изтеклата и оттеглената не се броят.
      tn("inquiries.compare.acceptStep.others", 1, { firms: "Светлина" }),
    ]);
    expect(screen.getByRole("button", { name: "Потвърдете приемането" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText(t("inquiries.compare.acceptStep.final"))).toBeInTheDocument();
    expect(document.querySelector('input[name="offer"]')).toHaveValue("9");
    expect(document.querySelector('input[name="firm"]')).toHaveValue("121");
    expect(screen.getAllByRole("link", { name: t("inquiries.compare.stepBack") })[0]).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/8/oferti",
    );
  });

  it("без задача, при залата и при нова версия изреченията са различни", async () => {
    api.getInquiry.mockResolvedValue({ ok: true, data: { ...INQUIRY, task: 7, category: "venue" } });
    const venue = await open({ priemane: "9" });
    expect(screen.queryByText(t("inquiries.compare.acceptStep.budget"))).toBeNull();
    venue.unmount();
    withRecipients(
      recipient(21, "Кадър", { offers: [{ ...OFFER, id: 13 }, { ...OFFER, status: "accepted", sent_at: "2026-11-01T09:00:00Z" }] }),
    );
    await open({ priemane: "13" });
    expect(screen.getByText(t("inquiries.compare.acceptStep.newVersion"))).toBeInTheDocument();
    expect(screen.queryByText(/Задачата/)).toBeNull();
    expect(screen.queryByText(/Офертите? на/)).toBeNull();
    expect(api.getInquiryTask).toHaveBeenCalledTimes(1);
  });

  it("вече имате сделка с друга фирма — казва се първо, заедно със сумата, която отпада от „Разходи“", async () => {
    secondAcceptance();
    taskOn(121);
    api.listDealsForOffers.mockResolvedValue({ ok: true, data: page([deal(121, "Кадър")]) });
    await open({ priemane: "10" });
    expect(sentences()[0]).toBe("Вече имате сделка с Кадър. Тя остава в сила — ще имате две сделки.");
    expect(sentences()).toContain(
      "В „Разходи“ за тази задача остава само новата цена; цената на Кадър отпада оттам.",
    );
    expect(screen.queryByText(t("inquiries.compare.acceptStep.budget"))).toBeNull();
    expect(api.listDealsForOffers).toHaveBeenCalledWith("token", 4, 1);
  });

  it("сделка от друго запитване за същото — също се казва; чужд вид и отменена не се броят", async () => {
    taskOn(null);
    api.getInquiry.mockResolvedValue({ ok: true, data: { ...INQUIRY, task: 7 } });
    api.listDealsForOffers.mockImplementation(async (_token: string, _wedding: number, number: number) => ({
      ok: true,
      data:
        number === 1
          ? page([deal(900, "Музиканти", { category: "music" }), deal(901, "Отмененото", { stage: "cancelled" })], "2")
          : page([deal(500, "Друго студио"), deal(501, "Трето студио")]),
    }));
    await open({ priemane: "9" });
    expect(sentences()[0]).toBe(
      tn("inquiries.compare.acceptStep.kept", 2, { firms: "Друго студио, Трето студио" }),
    );
    expect(sentences()[0]).not.toContain("две сделки");
    // Тяхната цена не е в реда на тази задача.
    expect(screen.getByText(t("inquiries.compare.acceptStep.budget"))).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("отпада");
  });

  it("отменената сделка не се брои, макар офертата да остава „приета“", async () => {
    secondAcceptance();
    api.listDealsForOffers.mockResolvedValue({ ok: true, data: page([deal(121, "Кадър", { stage: "cancelled" })]) });
    await open({ priemane: "10" });
    expect(document.body).not.toHaveTextContent("Вече имате сделка");
  });

  it("сделка със същата фирма от друго запитване — новата е следващата ѝ версия", async () => {
    api.listDealsForOffers.mockResolvedValue({ ok: true, data: page([deal(121, "Кадър")]) });
    await open({ priemane: "9" });
    expect(screen.getByText(t("inquiries.compare.acceptStep.newVersion"))).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Вече имате сделка с");
  });

  it("сделките не се прочетоха — ползват се приетите по запитването, иначе се казва, че не е проверено", async () => {
    api.listDealsForOffers.mockResolvedValue({ ok: false, status: 0 });
    const view = await open({ priemane: "9" });
    expect(screen.getByText(t("inquiries.compare.acceptStep.unchecked"))).toBeInTheDocument();
    view.unmount();
    secondAcceptance();
    taskOn(121);
    await open({ priemane: "10" });
    expect(sentences()[0]).toBe("Вече имате сделка с Кадър. Тя остава в сила — ще имате две сделки.");
    expect(screen.queryByText(t("inquiries.compare.acceptStep.unchecked"))).toBeNull();
  });

  it("отказ на скрита вече фирма не обещава разговор и нова оферта — нито на стъпката, нито след нея", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 404 });
    withRecipients(recipient(21, "Кадър", { offers: [OFFER] }));
    const step = await open({ otkaz: "9" });
    const gone = "Фирмата вече не се показва на сайта: не може да ви пише и да изпрати нова оферта.";
    expect(sentences()).toContain(gone);
    expect(screen.queryByText(t("inquiries.compare.declineStep.talk"))).toBeNull();
    step.unmount();
    withRecipients(recipient(21, "Кадър", { offers: [{ ...OFFER, status: "declined" }] }));
    await open({ gotovo: "otkazana", oferta: "9" });
    expect(screen.getByRole("status")).toHaveTextContent(gone);
    expect(screen.getByRole("status")).not.toHaveTextContent(t("inquiries.compare.done.declinedNext"));
  });

  it("примерна фирма и изключени писма — не се обещава писмо", async () => {
    const view = await open({ priemane: "10" });
    expect(screen.getByText(t("inquiries.compare.told.sample"))).toBeInTheDocument();
    view.unmount();
    api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: false });
    await open({ priemane: "9" });
    expect(screen.getByText(t("inquiries.compare.told.noMail", { name: "Кадър" }))).toBeInTheDocument();
  });

  it("отказ: фирмата научава, разговорът остава; бутонът е тих", async () => {
    await open({ otkaz: "9" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Отказвате ли офертата на Кадър?");
    expect(sentences()).toEqual([
      t("inquiries.compare.declineStep.closed"),
      "Кадър получава писмо, че сте отказали офертата.",
      t("inquiries.compare.declineStep.talk"),
      t("inquiries.compare.declineStep.others"),
    ]);
    const button = screen.getByRole("button", { name: "Потвърдете отказа" });
    expect(button.className).not.toContain("bg-gold");
    expect(button.className).not.toContain("bg-main ");
  });

  it("стъпка за затворена или чужда оферта не се отваря — показват се офертите с обяснение", async () => {
    for (const query of [{ priemane: "11" }, { otkaz: "12" }, { priemane: "999" }] as Array<Record<string, string>>) {
      const view = await open(query);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByText(t("inquiries.compare.closedStep"))).toBeInTheDocument();
      expect(cards()).toHaveLength(4);
      view.unmount();
    }
  });

  it("приемане на оферта, която може само да се откаже — казва, че не се приема", async () => {
    withRecipients(recipient(21, "Кадър", { offers: [{ ...OFFER, included: "" }] }));
    await open({ priemane: "9" });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(t("inquiries.compare.notAcceptable"))).toBeInTheDocument();
    expect(card("Кадър")).toHaveTextContent(t("inquiries.compare.reason.incomplete"));
  });
});
