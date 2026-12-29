import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FirmInquiry, FirmInquiryRow, FirmInquiryStatus } from "@/lib/api/firmInquiries";
import type { MeBusiness } from "@/lib/api/types";
import type { Session } from "@/lib/session";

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
const api = vi.hoisted(() => ({ listFirmInquiries: vi.fn(), getFirmInquiry: vi.fn(), getBusiness: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ sendReplyAction: vi.fn(), declineInquiryAction: vi.fn() }));
vi.mock("./offerActions", () => ({ saveOfferAction: vi.fn(), sendOfferAction: vi.fn(), withdrawOfferAction: vi.fn() }));

import { offer } from "./testing";
import { InquiriesScreen } from "./InquiriesScreen";
import { InquiryScreen } from "./InquiryScreen";

type Query = Record<string, string | string[] | undefined>;

function firm(id: number, status: MeBusiness["status"] = "approved", isListed = status === "approved"): MeBusiness {
  return {
    id,
    name: "Фото Лъч",
    category: "photo",
    status,
    my_role: "owner",
    is_listed: isListed,
    entitlements: [],
    features: {},
    modules: [],
  };
}

function signIn({ isDemo = false, verified = true, businesses = [firm(5)] } = {}) {
  session.requireUser.mockResolvedValue({
    user: { email: "f@primer.bg", email_verified: verified },
    businesses,
    weddings: [],
    kind: "business",
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
}

function row(id: number, status: FirmInquiryStatus, over: Partial<FirmInquiryRow["inquiry"]> = {}): FirmInquiryRow {
  return {
    id,
    status,
    created_at: "2026-12-20T09:05:00Z",
    first_reply_at: null,
    inquiry: {
      category: "photo",
      message: `Запитване ${id}`,
      event_date: "2027-06-14",
      guests_count: 1200,
      city: { slug: "sofia", name: "София" },
      details: { secret_key: "value" },
      ...over,
    },
  };
}

function detail(status: FirmInquiryStatus = "seen", over: Partial<FirmInquiry> = {}): FirmInquiry {
  return { ...row(9, status), messages: [], offers: [], ...over };
}

const said = (id: number, side: "couple" | "firm", text: string) => ({ id, side, text, created_at: `2026-12-2${id}T10:00:00Z` });

const list = async (query: Query = {}, rawFirm = "5") => render(await InquiriesScreen({ rawFirm, query }));
const one = async (query: Query = {}, rawInquiry = "9", rawFirm = "5") => render(await InquiryScreen({ rawFirm, rawInquiry, query }));

const page = (results: FirmInquiryRow[], count = results.length) => ({ ok: true, data: { count, next: null, previous: null, results } });

const replyBox = () => screen.queryByRole("textbox", { name: t("firmInquiries.reply.label") });
const declineLink = () => screen.queryByRole("link", { name: t("firmInquiries.decline.open") });

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.listFirmInquiries.mockResolvedValue(page([row(9, "new"), row(8, "answered")]));
  api.getFirmInquiry.mockResolvedValue({ ok: true, data: detail() });
});

describe("кой може да отвори „Запитвания“", () => {
  it.each([
    ["чужда или липсваща фирма", "99"],
    ["боклук в адреса", "abc"],
  ])("%s → „Няма такава страница“, без заявка към сървъра", async (_name, rawFirm) => {
    await expect(list({}, rawFirm)).rejects.toThrow("not-found");
    await expect(one({}, "9", rawFirm)).rejects.toThrow("not-found");
    expect(api.listFirmInquiries).not.toHaveBeenCalled();
    expect(api.getFirmInquiry).not.toHaveBeenCalled();
  });

  it("боклук вместо номер на запитване и чуждо запитване → „Няма такава страница“", async () => {
    await expect(one({}, "x")).rejects.toThrow("not-found");
    expect(api.getFirmInquiry).not.toHaveBeenCalled();
    api.getFirmInquiry.mockResolvedValue({ ok: false, status: 404 });
    await expect(one({}, "777")).rejects.toThrow("not-found");
  });

  it("личен профил (без фирми) → „Няма такава страница“", async () => {
    signIn({ businesses: [] });
    await expect(list()).rejects.toThrow("not-found");
  });

  it("сървърът не отговаря → „Опитайте пак“, не празен списък", async () => {
    api.listFirmInquiries.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await list();
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.unreachable"));
    expect(screen.queryByText(t("firmInquiries.list.emptyTitle"))).toBeNull();
  });
});

describe("отменена сделка", () => {
  it("в списъка и горе в запитването — вместо „Приета оферта“; отказаното си остава отказано", async () => {
    const cancelled = { ...row(9, "accepted"), deal_cancelled: true };
    api.listFirmInquiries.mockResolvedValue(
      page([cancelled, { ...cancelled, id: 8, awaits_reply: true }, { ...row(7, "accepted"), deal_cancelled: false }]),
    );
    const view = await list();
    const [first, second, third] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("Сделката е отменена");
    expect(first).not.toHaveTextContent("Приета оферта");
    expect(second).toHaveTextContent("Сделката е отменена");
    expect(second).toHaveTextContent("Чака отговора ви");
    expect(third).toHaveTextContent("Приета оферта");
    expect(third).not.toHaveTextContent("Сделката е отменена");
    view.unmount();
    const accepted = offer({ status: "accepted" });
    api.getFirmInquiry.mockResolvedValue({ ok: true, data: detail("accepted", { offers: [accepted], deal_cancelled: true, deal: 7 }) });
    await one();
    expect(screen.getByRole("banner", { hidden: true })).toHaveTextContent("Сделката е отменена");
  });
});

describe("заменена оферта", () => {
  it("в списъка и горе в запитването — спокойна значка вместо „Приета оферта“", async () => {
    const replaced = { ...row(9, "accepted"), deal_replaced: true };
    api.listFirmInquiries.mockResolvedValue(
      page([
        replaced,
        { ...replaced, id: 8, status: "offer" },
        { ...replaced, id: 7, deal_cancelled: true },
        { ...replaced, id: 6, awaits_reply: true },
        { ...row(5, "accepted"), deal_replaced: false },
      ]),
    );
    const view = await list();
    const [first, offered, cancelled, waits, inForce] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("Заменена оферта");
    expect(first).not.toHaveTextContent("Приета оферта");
    expect(offered).toHaveTextContent("Изпратена оферта");
    expect(offered).not.toHaveTextContent("Заменена оферта");
    expect(cancelled).toHaveTextContent("Сделката е отменена");
    expect(cancelled).not.toHaveTextContent("Заменена оферта");
    expect(waits).toHaveTextContent("Заменена оферта");
    expect(waits).toHaveTextContent("Чака отговора ви");
    expect(inForce).toHaveTextContent("Приета оферта");
    view.unmount();
    const accepted = offer({ status: "accepted" });
    api.getFirmInquiry.mockResolvedValue({ ok: true, data: detail("accepted", { offers: [accepted], deal_replaced: true, deal: 7 }) });
    await one();
    const head = screen.getByRole("banner", { hidden: true });
    expect(head).toHaveTextContent("Заменена оферта");
    expect(head).not.toHaveTextContent("Приета оферта");
  });
});

describe("списъкът", () => {
  it("редът е на сървъра; всяко носи дата, град, гости и състояние с думи", async () => {
    await list();
    expect(api.listFirmInquiries).toHaveBeenCalledWith("at", 5, 1);
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("Запитване 9");
    expect(cards[1]).toHaveTextContent("Запитване 8");
    const first = within(cards[0]!);
    expect(first.getByRole("heading", { level: 2 })).toHaveTextContent("Сватба на 14 юни 2027 г.");
    expect(first.getByText("20 декември 2026 г.")).toBeInTheDocument();
    expect(first.getByText("София")).toBeInTheDocument();
    expect(first.getByText("1 200")).toBeInTheDocument();
    expect(first.getByRole("link")).toHaveAttribute("href", "/moyata-firma/5/zapitvania/9");
    expect(first.getByRole("link")).toHaveAttribute("data-prefetch", "false");
    expect(document.body.textContent).not.toContain("secret_key");
  });

  it.each([
    ["new", [t("firmInquiries.state.new"), t("firmInquiries.state.waiting")]],
    ["seen", [t("firmInquiries.state.waiting")]],
    ["answered", [t("firmInquiries.state.answered")]],
    ["offer", [t("firmInquiries.state.offer")]],
    ["accepted", [t("firmInquiries.state.accepted")]],
    ["declined", [t("firmInquiries.state.declined")]],
    ["closed", [t("firmInquiries.state.closed")]],
  ] as const)("състояние %s", async (status, words) => {
    api.listFirmInquiries.mockResolvedValue(page([row(9, status)]));
    await list();
    for (const word of words) expect(screen.getByText(word)).toBeInTheDocument();
    if (status !== "new" && status !== "seen") expect(screen.queryByText(t("firmInquiries.state.waiting"))).toBeNull();
    expect(document.body.textContent).not.toContain(status);
  });

  it.each([
    ["answered", [t("firmInquiries.state.newMessage")]],
    ["offer", [t("firmInquiries.state.offer")]],
    ["accepted", [t("firmInquiries.state.accepted")]],
  ] as const)("двойката е писала след отговора (%s): чака отговор и се вижда в списъка", async (status, words) => {
    api.listFirmInquiries.mockResolvedValue(page([{ ...row(9, status), awaits_reply: true }]));
    await list();
    for (const word of [...words, t("firmInquiries.state.waiting")]) expect(screen.getByText(word)).toBeInTheDocument();
    expect(screen.queryByText(t("firmInquiries.state.answered"))).toBeNull();
    expect(screen.getByRole("listitem")).toHaveClass("border-l-gold");
  });

  it.each([
    ["отговорено, без ново от двойката", "answered", false],
    ["отказано, макар сървърът да е объркал", "declined", true],
  ] as const)("%s: не чака и няма златен кант", async (_name, status, awaits) => {
    api.listFirmInquiries.mockResolvedValue(page([{ ...row(9, status), awaits_reply: awaits }]));
    await list();
    expect(screen.queryByText(t("firmInquiries.state.waiting"))).toBeNull();
    expect(screen.getByRole("listitem")).not.toHaveClass("border-l-gold");
  });

  it("без дата, град и брой — „Не е посочено“, не нула", async () => {
    api.listFirmInquiries.mockResolvedValue(page([row(9, "new", { event_date: null, guests_count: null, city: null })]));
    await list();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(t("firmInquiries.titleNoDate"));
    expect(screen.getAllByText(t("firmInquiries.facts.notGiven"))).toHaveLength(2);
  });

  it("празно: казва, че тук ще се появят; невидимата фирма — че не могат да ѝ пращат", async () => {
    api.listFirmInquiries.mockResolvedValue(page([]));
    const view = await list();
    expect(screen.getByText(t("firmInquiries.list.emptyText"))).toBeInTheDocument();
    view.unmount();

    signIn({ businesses: [firm(5, "hidden")] });
    await list();
    expect(screen.getByText(t("firmInquiries.list.emptyNotVisible"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.notVisible.hidden"))).toBeInTheDocument();
  });

  it("пробният профил чете защо няма истински двойки", async () => {
    signIn({ isDemo: true });
    api.listFirmInquiries.mockResolvedValue(page([]));
    await list();
    expect(screen.getByText(t("firmInquiries.demo"))).toBeInTheDocument();
    expect(screen.getByText(t("states.demoMark"))).toBeInTheDocument();
    // Запитване на истинска двойка тук никога няма да се появи — не се обещава.
    expect(screen.getByText(t("firmInquiries.list.demoEmptyTitle"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.list.demoEmptyText"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmInquiries.list.emptyTitle"))).toBeNull();
    expect(screen.queryByText(t("firmInquiries.list.emptyText"))).toBeNull();
  });

  it("над 20 — страници; след последната → към първата", async () => {
    api.listFirmInquiries.mockResolvedValue(page([row(9, "new")], 45));
    await list({ page: "2" });
    expect(api.listFirmInquiries).toHaveBeenCalledWith("at", 5, 2);
    expect(screen.getByRole("link", { name: t("nav.pagination.next") })).toHaveAttribute("href", "/moyata-firma/5/zapitvania?page=3");
    expect(screen.getByRole("link", { name: t("nav.pagination.previous") })).toHaveAttribute("href", "/moyata-firma/5/zapitvania");

    api.listFirmInquiries.mockResolvedValue({ ok: false, status: 404 });
    await expect(list({ page: "99" })).rejects.toThrow("redirect:/moyata-firma/5/zapitvania");
  });
});

describe("едно запитване", () => {
  it("какво пита двойката и разговорът по реда си; без имена и без непознати полета", async () => {
    api.getFirmInquiry.mockResolvedValue({
      ok: true,
      data: detail("answered", { messages: [said(1, "firm", "Първо"), said(2, "couple", "Второ")] }),
    });
    await one();
    expect(api.getFirmInquiry).toHaveBeenCalledWith("at", 5, 9);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Сватба на 14 юни 2027 г.");
    expect(screen.getByText("Запитване 9")).toBeInTheDocument();
    const talk = screen.getAllByRole("listitem");
    expect(talk[0]).toHaveTextContent(t("firmInquiries.talk.you"));
    expect(talk[0]).toHaveTextContent("Първо");
    expect(talk[0]).toHaveTextContent("21 декември 2026 г., 12:00 ч.");
    expect(talk[1]).toHaveTextContent(t("firmInquiries.talk.couple"));
    expect(talk[1]).toHaveTextContent("Второ");
    expect(screen.getByText(t("firmInquiries.talk.coupleWaits"))).toBeInTheDocument();
    // Значките горе казват същото като списъка, не „Отговорихте“.
    expect(screen.getByText(t("firmInquiries.state.newMessage"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.state.waiting"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmInquiries.state.answered"))).toBeNull();
    expect(replyBox()).toBeInTheDocument();
    expect(declineLink()).toHaveAttribute("href", "/moyata-firma/5/zapitvania/9?stapka=otkaz");
    expect(declineLink()).toHaveAttribute("data-prefetch", "false");
    expect(document.body.textContent).not.toContain("value");
  });

  it.each([
    ["пробният профил", { isDemo: true }, "firmInquiries.reply.demo"],
    ["непотвърден имейл", { verified: false }, "firmInquiries.reply.unverified"],
  ] as const)("%s само чете: без поле и без отказ — и на стъпката за отказ", async (_who, options, note) => {
    signIn(options);
    await one({ stapka: "otkaz" });
    expect(screen.getByText(t(note))).toBeInTheDocument();
    expect(replyBox()).toBeNull();
    expect(declineLink()).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Запитване 9")).toBeInTheDocument();
  });

  it.each(["draft", "pending", "returned", "hidden", "approved"] as const)(
    "фирма, която двойките не виждат (%s): казва защо, без поле; отказът остава, защото сървърът го приема",
    async (status) => {
      signIn({ businesses: [firm(5, status, false)] });
      await one();
      expect(screen.getByText(t("firmInquiries.notVisible.title"))).toBeInTheDocument();
      expect(screen.getByText(t(`firmInquiries.notVisible.${status}`))).toBeInTheDocument();
      expect(replyBox()).toBeNull();
      expect(declineLink()).toBeInTheDocument();
    },
  );

  it("отказано: без нов отказ, но разговорът остава отворен — сървърът приема реплики", async () => {
    api.getFirmInquiry.mockResolvedValue({ ok: true, data: detail("declined") });
    await one({ gotovo: "otkazano" });
    expect(screen.getByText(t("firmInquiries.decline.done"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.reply.afterDecline"))).toBeInTheDocument();
    expect(replyBox()).toBeInTheDocument();
    expect(declineLink()).toBeNull();
  });

  it("бележката за отказ не излиза само защото е написана в адреса", async () => {
    await one({ gotovo: "otkazano" });
    expect(screen.queryByText(t("firmInquiries.decline.done"))).toBeNull();
  });

  it.each([
    ["приета оферта", detail("accepted", { offers: [offer({ status: "accepted" })] })],
    ["нова версия след приета", detail("offer", { offers: [offer({ id: 2 }), offer({ id: 1, status: "accepted" })] })],
  ])("%s: не може да се откаже — и на стъпката в адреса", async (_name, data) => {
    api.getFirmInquiry.mockResolvedValue({ ok: true, data });
    await one({ stapka: "otkaz" });
    expect(declineLink()).toBeNull();
    expect(screen.queryByRole("button", { name: t("firmInquiries.decline.submit") })).toBeNull();
    expect(screen.getByText(t("firmInquiries.decline.accepted"))).toBeInTheDocument();
  });

  it("стъпката за отказ: казва какво следва и праща само номерата — причина сървърът не приема", async () => {
    await one({ stapka: "otkaz" });
    expect(screen.getByText(t("firmInquiries.decline.told"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.decline.final"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.decline.explainFirst"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmInquiries.decline.sentOffer"))).toBeNull();
    expect(screen.getByRole("button", { name: t("firmInquiries.decline.submit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmInquiries.decline.back") })).toHaveAttribute("href", "/moyata-firma/5/zapitvania/9");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it.each([
    ["sent", "firmInquiries.decline.sentOffer"],
    ["draft", "firmInquiries.decline.draftOffer"],
  ] as const)("с оферта (%s) отказът казва какво става с нея", async (status, key) => {
    api.getFirmInquiry.mockResolvedValue({ ok: true, data: detail("offer", { offers: [offer({ status })] }) });
    await one({ stapka: "otkaz" });
    expect(screen.getByText(t(key))).toBeInTheDocument();
  });
});
