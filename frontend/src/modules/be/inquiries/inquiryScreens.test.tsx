import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dictionary, t } from "@/i18n";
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
const api = vi.hoisted(() => ({ listInquiries: vi.fn(), getInquiry: vi.fn(), getBusiness: vi.fn(), listCoupleDeals: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ sendMessageAction: vi.fn() }));

import { InquiriesScreen } from "./InquiriesScreen";
import { InquiryScreen } from "./InquiryScreen";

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

const HELPER = wedding({ my_role: "helper", rights: ["profile:read", "tasks:read"] as WeddingRight[] });

const OFFER: InquiryOffer = {
  id: 9,
  status: "sent",
  included: "Осем часа снимане.",
  final_price: "1200.00",
  deposit_amount: "300.00",
  currency: "EUR",
  performance_date: "2099-09-04",
  valid_until: "2099-08-01",
  withdrawal_note: "Без неустойка до 30 дни преди датата.",
  message: "Очакваме ви.",
  sent_at: "2026-12-02T09:00:00Z",
  decided_at: null,
  is_expired: false,
};

function recipient(id: number, business: number, name: string, over: Partial<InquiryRecipient> = {}): InquiryRecipient {
  return {
    id,
    business: { id: business, name },
    status: "new",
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
  message: "Търсим фотограф за целия ден.",
  event_date: "2099-09-04",
  guests_count: 1200,
  task: null,
  is_open: true,
  created_at: "2026-12-01T10:00:00Z",
  recipients: [
    recipient(21, 101, "Кадър", {
      status: "answered",
      messages: [
        { id: 1, side: "couple", text: "Свободни ли сте?", created_at: "2026-12-01T11:00:00Z" },
        { id: 2, side: "firm", text: "Да, свободни сме.", created_at: "2026-12-01T12:05:00Z" },
      ],
    }),
    recipient(22, 102, "Светлина", { status: "offer", offers: [OFFER] }),
    recipient(23, 103, "Старата камера", { status: "declined" }),
  ],
};

const FIRMS: Record<number, { is_demo: boolean }> = { 101: { is_demo: false }, 102: { is_demo: true } };

beforeEach(() => {
  vi.clearAllMocks();
  session.requireUser.mockResolvedValue(signedIn());
  session.getAccessToken.mockResolvedValue("token");
  api.getBusiness.mockImplementation(async (id: number) =>
    FIRMS[id] ? { ok: true, data: { ...FIRMS[id], city: { name: "София" } } } : { ok: false, status: 404 },
  );
  api.listInquiries.mockResolvedValue({ ok: true, data: { count: 1, next: null, previous: null, results: [INQUIRY] } });
  api.getInquiry.mockResolvedValue({ ok: true, data: INQUIRY });
  api.listCoupleDeals.mockResolvedValue({ ok: true, data: [] });
});

const list = async (props: { sent?: boolean; page?: number } = {}) =>
  render(await InquiriesScreen({ sent: false, ...props }));
const open = async (query: Record<string, string> = {}, rawInquiry = "8") =>
  render(await InquiryScreen({ rawInquiry, query }));
const part = (name: string) => screen.getByRole("region", { name });
const boxes = () => screen.queryAllByRole("textbox");

describe("списъкът със запитвания", () => {
  it("вид, кога е изпратено, колко фирми и докъде сме с всяка — по реда на сървъра", async () => {
    api.listInquiries.mockResolvedValue({
      ok: true,
      data: {
        count: 2,
        results: [INQUIRY, { ...INQUIRY, id: 3, category: "venue", recipients: [recipient(30, 101, "Кадър")] }],
      },
    });
    await list();
    expect(screen.getAllByRole("heading", { level: 2 }).map((item) => item.textContent)).toEqual([
      dictionary.kinds.photo,
      dictionary.kinds.venue,
    ]);
    expect(screen.getByText("Изпратено на 1 декември 2026 г., 12:00 ч. до 3 фирми")).toBeInTheDocument();
    expect(screen.getByText("Изпратено на 1 декември 2026 г., 12:00 ч. до 1 фирма")).toBeInTheDocument();
    const [first] = screen.getAllByRole("list", { name: t("inquiries.list.firms") });
    const rows = within(first!).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Кадър");
    expect(rows[0]).toHaveTextContent("Отговорила");
    expect(rows[1]).toHaveTextContent("Получена оферта");
    expect(rows[1]).toHaveTextContent(t("states.demoMark"));
    expect(rows[0]).not.toHaveTextContent(t("states.demoMark"));
    expect(rows[2]).toHaveTextContent("Отказала");
    const [link] = screen.getAllByRole("link", { name: /^Отворете разговорите/ });
    expect(link).toHaveAttribute("href", "/moyata-svatba/zapitvania/8");
    expect(link).toHaveAttribute("data-prefetch", "false");
    expect(api.listInquiries).toHaveBeenCalledWith("token", 4, 1);
  });

  it("фирма, която вече не се показва, е означена и в списъка", async () => {
    api.listInquiries.mockResolvedValue({
      ok: true,
      data: {
        count: 1,
        results: [
          {
            ...INQUIRY,
            recipients: [
              recipient(31, 103, "Залезът", { status: "new" }),
              recipient(32, 104, "Изгревът", { status: "seen" }),
              recipient(33, 105, "Старата камера", { status: "offer" }),
              recipient(34, 101, "Кадър"),
            ],
          },
        ],
      },
    });
    await list();
    const rows = within(screen.getByRole("list", { name: t("inquiries.list.firms") })).getAllByRole("listitem");
    for (const row of rows.slice(0, 3)) expect(row).toHaveTextContent("Вече не се показва");
    expect(rows[0]).not.toHaveTextContent("Чака отговор");
    expect(rows[1]).not.toHaveTextContent("чака отговор");
    expect(rows[2]).toHaveTextContent("Получена оферта");
    expect(rows[3]).not.toHaveTextContent("Вече не се показва");
  });

  it("отменената сделка и заменената оферта не се водят „Приета оферта“", async () => {
    const accepted = (id: number, over: Partial<InquiryRecipient>) =>
      recipient(id, 101, `Фирма ${id}`, { status: "accepted", ...over });
    const recipients = [
      accepted(41, { deal_cancelled: true }),
      accepted(42, { deal_replaced: true }),
      accepted(43, { deal_cancelled: false, deal_replaced: false }),
      accepted(44, { deal_replaced: true, status: "offer" }),
      accepted(45, { deal_cancelled: true, status: "declined" }),
    ];
    api.listInquiries.mockResolvedValue({ ok: true, data: { count: 1, results: [{ ...INQUIRY, recipients }] } });
    await list();
    const rows = within(screen.getByRole("list", { name: t("inquiries.list.firms") })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Фирма 41Сделката е отменена",
      "Фирма 42Заменена оферта",
      "Фирма 43Приета оферта",
      "Фирма 44Получена оферта",
      "Фирма 45Отказала",
    ]);
  });

  it("празен списък — обяснение и път към търсенето", async () => {
    api.listInquiries.mockResolvedValue({ ok: true, data: { count: 0, results: [] } });
    await list();
    expect(screen.getByText(t("inquiries.list.empty.title"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("inquiries.list.search") })).toHaveAttribute("href", "/tarsene");
  });

  it("след изпратено запитване — „готово“ над списъка", async () => {
    await list({ sent: true });
    expect(screen.getByRole("status")).toHaveTextContent("Запитването е изпратено");
  });

  it("много запитвания — по страници; страница след последната връща на първата", async () => {
    api.listInquiries.mockResolvedValue({ ok: true, data: { count: 45, results: [INQUIRY] } });
    await list({ page: 2 });
    expect(screen.getByRole("link", { name: dictionary.nav.pagination.next })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania?page=3",
    );
    api.listInquiries.mockResolvedValue({ ok: false, status: 404 });
    await expect(list({ page: 9 })).rejects.toThrow("redirect:/moyata-svatba/zapitvania");
  });

  it("сървърът не отговаря — „Опитайте пак“, не празен списък", async () => {
    api.listInquiries.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await list();
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.unreachable"));
    expect(screen.queryByText(t("inquiries.list.empty.title"))).toBeNull();
  });

  it("помощник и профил на фирма — едно изречение, без заявка за запитванията", async () => {
    session.requireUser.mockResolvedValue(signedIn({ weddings: [HELPER] }));
    await list();
    expect(screen.getByRole("status")).toHaveTextContent(t("inquiries.list.helper"));
    session.requireUser.mockResolvedValue(signedIn({ weddings: [], kind: "business" }));
    await list();
    expect(screen.getByText(t("inquiries.gate.business"))).toBeInTheDocument();
    expect(api.listInquiries).not.toHaveBeenCalled();
  });
});

describe("едно запитване", () => {
  it("какво е попитано и по една отделна част за всяка фирма", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`Запитване · ${dictionary.kinds.photo}`);
    expect(screen.getByText("Търсим фотограф за целия ден.")).toBeInTheDocument();
    expect(screen.getAllByRole("definition")[0]).toHaveTextContent("4 септември 2099 г.");
    expect(screen.getByText("1\u00a0200", { normalizer: (text) => text })).toBeInTheDocument();
    expect(screen.getByText(t("inquiries.detail.separate"))).toBeInTheDocument();
    expect(within(part("Кадър")).getByRole("link", { name: "Кадър" })).toHaveAttribute("href", "/firmi/101");
    expect(within(part("Светлина")).getByText(t("states.demoMark"))).toBeInTheDocument();
    expect(within(part("Кадър")).queryByText(t("states.demoMark"))).toBeNull();
  });

  it("разговорът е по ред, с кой и кога, и остава в частта на своята фирма; формата е под него", async () => {
    await open();
    const talk = part("Кадър");
    const [first, second] = within(talk).getAllByRole("listitem");
    expect(first).toHaveTextContent("Вие · 1 декември 2026 г., 13:00 ч.");
    expect(second).toHaveTextContent("Кадър · 1 декември 2026 г., 14:05 ч.");
    expect(second).toHaveAttribute("id", "posledno-21");
    const box = within(talk).getByRole("textbox", { name: "Напишете на Кадър" });
    expect(second!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(part("Светлина")).queryByText("Да, свободни сме.")).toBeNull();
    expect(within(part("Светлина")).getByText(/^Още няма нищо написано\./)).toBeInTheDocument();
    expect(boxes()).toHaveLength(3);
  });

  it("офертата е в частта на фирмата си с главното; приемането е на екрана с офертите", async () => {
    await open();
    const offer = part("Светлина");
    for (const text of ["1 200 €", "300 €", "1 август 2099 г.", "Осем часа снимане.", "Очакваме ви."]) {
      expect(offer).toHaveTextContent(text);
    }
    expect(offer).toHaveTextContent(t("inquiries.offer.status.sent"));
    expect(within(offer).getByRole("link", { name: "Вижте офертите и отговорете — Светлина" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/8/oferti",
    );
    expect(within(offer).queryByRole("button", { name: /Приемете|Откажете/ })).toBeNull();
    expect(screen.getByRole("link", { name: t("inquiries.compare.open") })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/8/oferti",
    );
    expect(screen.getByText("Имате оферта от 1 фирма.")).toBeInTheDocument();
    expect(part("Кадър")).not.toHaveTextContent("1 200 €");
  });

  it("изтекла, оттеглена и приета оферта казват какви са", async () => {
    api.getInquiry.mockResolvedValue({
      ok: true,
      data: {
        ...INQUIRY,
        recipients: [
          recipient(22, 102, "Светлина", {
            offers: [
              { ...OFFER, id: 1, is_expired: true },
              { ...OFFER, id: 2, status: "withdrawn" },
              { ...OFFER, id: 3, status: "accepted" },
              { ...OFFER, id: 4, status: "declined" },
            ],
          }),
        ],
      },
    });
    await open();
    for (const key of ["expired", "withdrawn", "accepted", "declined"] as const) {
      expect(screen.getByText(t(`inquiries.offer.status.${key}`))).toBeInTheDocument();
    }
  });

  it("„отговорете“ се казва само когато оферта наистина чака този човек", async () => {
    const link = async (offers: InquiryOffer[], business = 101) => {
      api.getInquiry.mockResolvedValue({
        ok: true,
        data: { ...INQUIRY, recipients: [recipient(22, business, "Светлина", { offers })] },
      });
      const view = await open();
      const text = within(part("Светлина")).getByRole("link", { name: /^Вижте офертите.* — Светлина$/ }).textContent;
      view.unmount();
      return text;
    };
    expect(await link([OFFER])).toBe("Вижте офертите и отговорете");
    // Скрита вече фирма: офертата ѝ още може да се откаже.
    expect(await link([OFFER], 103)).toBe("Вижте офертите и отговорете");
    for (const closed of [
      { status: "accepted" },
      { status: "declined" },
      { status: "withdrawn" },
      { is_expired: true },
    ] as Array<Partial<InquiryOffer>>) {
      expect(await link([{ ...OFFER, ...closed }])).toBe("Вижте офертите");
    }
    for (const reader of [signedIn({ isDemo: true }), signedIn({}, false)]) {
      session.requireUser.mockResolvedValue(reader);
      expect(await link([OFFER])).toBe("Вижте офертите");
    }
  });

  it("задачата, от която е запитването, се вижда в списъка и в него и води към реда ѝ", async () => {
    const linked = { ...INQUIRY, task: 7, task_title: "Изберете фотограф" };
    api.getInquiry.mockResolvedValue({ ok: true, data: linked });
    api.listInquiries.mockResolvedValue({ ok: true, data: { count: 2, results: [linked, { ...INQUIRY, id: 3 }] } });
    for (const show of [open, list]) {
      const view = await show();
      const links = screen.getAllByRole("link", { name: "„Изберете фотограф“" });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute("href", "/moyata-svatba/zadachi?zadacha=7");
      view.unmount();
    }
  });

  it("„Задачи“ показват друга сватба → името на задачата е без връзка", async () => {
    // Запитванията са на миналата своя сватба (само там ги чете), а „Задачи“ избират предстоящата на друг.
    session.requireUser.mockResolvedValue(
      signedIn({ weddings: [wedding({ date: "2001-09-04" }), { ...HELPER, id: 5 }] }),
    );
    const linked = { ...INQUIRY, task: 7, task_title: "Изберете фотограф" };
    api.getInquiry.mockResolvedValue({ ok: true, data: linked });
    api.listInquiries.mockResolvedValue({ ok: true, data: { count: 1, results: [linked] } });
    for (const show of [open, list]) {
      const view = await show();
      expect(screen.getByText("„Изберете фотограф“")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "„Изберете фотограф“" })).toBeNull();
      view.unmount();
    }
  });

  it("отказана оферта се казва и в списъка, и в разговора; без полето остава „Отговорила“", async () => {
    const offered = (offer_declined?: boolean) => ({
      ...INQUIRY,
      recipients: [recipient(21, 101, "Кадър", { status: "answered", offer_declined })],
    });
    for (const [declined, shown, hidden] of [
      [true, "inquiries.state.offerDeclined", "inquiries.state.answered"],
      [undefined, "inquiries.state.answered", "inquiries.state.offerDeclined"],
    ] as const) {
      api.getInquiry.mockResolvedValue({ ok: true, data: offered(declined) });
      api.listInquiries.mockResolvedValue({ ok: true, data: { count: 1, results: [offered(declined)] } });
      for (const show of [open, list]) {
        const view = await show();
        expect(screen.getByText(t(shown))).toBeInTheDocument();
        expect(screen.queryByText(t(hidden))).toBeNull();
        view.unmount();
      }
    }
  });

  it("приетата оферта в разговора води към сделката си; другите — не", async () => {
    api.getInquiry.mockResolvedValue({
      ok: true,
      data: {
        ...INQUIRY,
        recipients: [
          recipient(22, 102, "Светлина", {
            offers: [
              { ...OFFER, id: 3, status: "accepted" },
              { ...OFFER, id: 4, status: "declined" },
            ],
          }),
        ],
      },
    });
    api.listCoupleDeals.mockResolvedValue({ ok: true, data: [{ id: 31, inquiry: 8, business: { id: 102 } }] });
    await open();
    const links = screen.getAllByRole("link", { name: `${t("inquiries.offer.toDeal")} — Светлина` });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/moyata-svatba/sdelki/31"]);
  });

  it("приета оферта с отменена сделка или заменена от друг разговор го казва в разговора", async () => {
    const show = async (over: Partial<InquiryRecipient>) => {
      const offers = [{ ...OFFER, status: "accepted" as const, decided_at: "2026-12-20T10:00:00Z" }];
      api.getInquiry.mockResolvedValue({
        ok: true,
        data: { ...INQUIRY, recipients: [recipient(22, 101, "Кадър", { status: "accepted", offers, ...over })] },
      });
      const view = await open();
      const text = part("Кадър").textContent;
      const link = within(part("Кадър")).queryByRole("link", { name: /^Към/ });
      view.unmount();
      return { text, link };
    };
    const cancelled = await show({ deal_cancelled: true });
    expect(cancelled.text).toContain("Приехте я на 20 декември 2026\u00a0г., но сделката после е отменена.");
    expect(cancelled.text).not.toContain("Приета");
    expect(cancelled.link).not.toBeNull();
    const replaced = await show({ deal_replaced: true });
    expect(replaced.text).toContain("Приета по-рано — вече е заменена");
    expect(replaced.text).toContain("Сега важат условията в сделката.");
    expect(replaced.text).not.toContain("Приета оферта");
    expect((await show({})).text).toContain("Приета оферта");
  });

  it("бройката над бутона е на фирмите с оферта — оттеглените и заменените не я надуват", async () => {
    api.getInquiry.mockResolvedValue({
      ok: true,
      data: {
        ...INQUIRY,
        recipients: [
          recipient(21, 101, "Кадър", { offers: [OFFER] }),
          recipient(22, 102, "Светлина", {
            offers: [
              { ...OFFER, id: 1, status: "withdrawn" },
              { ...OFFER, id: 2, status: "withdrawn" },
              { ...OFFER, id: 3 },
            ],
          }),
          recipient(23, 103, "Старата камера", { status: "seen" }),
        ],
      },
    });
    await open();
    expect(screen.getByText("Имате оферти от 2 фирми.")).toBeInTheDocument();
  });

  it("фирма, която вече не се показва: без връзка към страницата ѝ и казано защо", async () => {
    await open();
    const gone = part("Старата камера");
    expect(within(gone).queryByRole("link", { name: "Старата камера" })).toBeNull();
    expect(gone).toHaveTextContent(t("inquiries.detail.notShown"));
    expect(gone).toHaveTextContent(t("inquiries.detail.declined"));
  });

  it("пробният профил и непотвърденият имейл четат без форми и знаят защо", async () => {
    session.requireUser.mockResolvedValue(signedIn({ isDemo: true }));
    const demo = await open();
    expect(boxes()).toHaveLength(0);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(t("inquiries.talk.demo"))).toBeInTheDocument();
    expect(screen.getByText("Да, свободни сме.")).toBeInTheDocument();
    demo.unmount();
    session.requireUser.mockResolvedValue(signedIn({}, false));
    await open();
    expect(boxes()).toHaveLength(0);
    expect(screen.getByText(t("inquiries.talk.unverified"))).toBeInTheDocument();
  });

  it("помощникът не вижда нищо и сървърът не се пита", async () => {
    session.requireUser.mockResolvedValue(signedIn({ weddings: [HELPER] }));
    await open();
    expect(screen.getByRole("status")).toHaveTextContent(t("inquiries.list.helper"));
    expect(api.getInquiry).not.toHaveBeenCalled();
    expect(screen.queryByText("Търсим фотограф за целия ден.")).toBeNull();
  });

  it("чуждо, липсващо и по скрита задача (404) и боклук в адреса — „Няма такава страница“", async () => {
    api.getInquiry.mockResolvedValue({ ok: false, status: 404 });
    await expect(open()).rejects.toThrow("not-found");
    await expect(open({}, "abc")).rejects.toThrow("not-found");
  });

  it("запитване от друга своя сватба се намира и казва от коя е", async () => {
    session.requireUser.mockResolvedValue(
      signedIn({ weddings: [wedding(), wedding({ id: 5, title: "Старата", date: "2020-01-01" })] }),
    );
    api.getInquiry.mockImplementation(async (_token: string, id: number) =>
      id === 5 ? { ok: true, data: INQUIRY } : { ok: false, status: 404 },
    );
    await open();
    expect(screen.getByText("Запитванията за сватбата „Старата“.")).toBeInTheDocument();
  });

  it("бележката „изпратено“ стои само при фирмата, на която е писано, и е една", async () => {
    const errors = vi.spyOn(console, "error");
    await open({ gotovo: "replika", firma: "21" });
    expect(within(part("Кадър")).getAllByRole("status")).toHaveLength(1);
    expect(within(part("Кадър")).getByRole("status")).toHaveTextContent(t("inquiries.talk.sent"));
    // Два еднакви ключа в React удвояват бележката при следващата реплика — тук се хваща.
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(within(part("Светлина")).queryByRole("status")).toBeNull();
  });

  it("примерна фирма: след изпратено не се обещава, че някой ще го види", async () => {
    await open({ gotovo: "replika", firma: "22" });
    const note = within(part("Светлина")).getByRole("status");
    expect(note).toHaveTextContent("Записано е в разговора. Фирмата е примерна — никой няма да отговори.");
    expect(note).not.toHaveTextContent("ще го види");
  });

  describe("празен разговор — изречението следва състоянието", () => {
    const sentence = async (business: number, over: Partial<InquiryRecipient> = {}) => {
      api.getInquiry.mockResolvedValue({
        ok: true,
        data: { ...INQUIRY, recipients: [recipient(21, business, "Кадър", over)] },
      });
      const view = await open();
      const text = within(part("Кадър")).getByText(/^Още няма нищо написано/).textContent;
      view.unmount();
      return text;
    };
    const nothing = "Още няма нищо написано.";

    it("чака отговор — изчакайте или ѝ напишете", async () => {
      for (const status of ["new", "seen"] as const) {
        expect(await sentence(101, { status })).toBe(`${nothing} Изчакайте отговора на фирмата или ѝ напишете.`);
      }
    });

    it("отказала, примерна или вече с оферта — отговор не се чака", async () => {
      expect(await sentence(101, { status: "declined" })).toBe(`${nothing} Напишете ѝ.`);
      expect(await sentence(102)).toBe(nothing);
      expect(await sentence(101, { status: "offer", offers: [OFFER] })).toBe(`${nothing} Напишете ѝ.`);
    });

    it("вече не се показва — нито чакане, нито покана да пишете", async () => {
      expect(await sentence(103)).toBe(nothing);
    });

    it("без форма (пробен профил, непотвърден имейл) — без „напишете“", async () => {
      for (const current of [signedIn({ isDemo: true }), signedIn({}, false)]) {
        session.requireUser.mockResolvedValue(current);
        expect(await sentence(101)).toBe(`${nothing} Изчакайте отговора на фирмата.`);
        expect(await sentence(101, { status: "declined" })).toBe(nothing);
        expect(await sentence(102)).toBe(nothing);
      }
    });
  });

  it("фирма, която вече не се показва: не „чака отговор“ и офертата ѝ не може да се приеме", async () => {
    const offers = [OFFER, { ...OFFER, id: 10, is_expired: true }];
    api.getInquiry.mockResolvedValue({
      ok: true,
      data: {
        ...INQUIRY,
        recipients: [
          recipient(23, 103, "Старата камера", { status: "offer", offers }),
          recipient(24, 104, "Залезът", { status: "seen" }),
        ],
      },
    });
    await open();
    const offered = part("Старата камера");
    expect(offered).toHaveTextContent("Получена оферта");
    expect(offered).toHaveTextContent("Не може да се приеме — фирмата вече не се показва");
    expect(offered).toHaveTextContent(t("inquiries.offer.status.expired"));
    expect(offered).not.toHaveTextContent(t("inquiries.offer.status.sent"));
    const waiting = part("Залезът");
    expect(within(waiting).getByText("Вече не се показва")).toBeInTheDocument();
    expect(waiting).not.toHaveTextContent("чака отговор");
    expect(waiting).not.toHaveTextContent("Чака отговор");
  });

  it("„Опреснете“ е връзка, която сменя адреса и остава при същата фирма", async () => {
    const view = await open();
    const refresh = () => screen.getByRole("link", { name: "Опреснете — Кадър" });
    expect(refresh()).toHaveAttribute("href", "/moyata-svatba/zapitvania/8?opresni=1#posledno-21");
    view.unmount();
    await open({ opresni: "1" });
    expect(refresh()).toHaveAttribute("href", "/moyata-svatba/zapitvania/8#posledno-21");
  });
});
