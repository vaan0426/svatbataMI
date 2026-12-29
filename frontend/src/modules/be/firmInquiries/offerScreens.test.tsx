import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FirmInquiry, FirmOffer } from "@/lib/api/firmInquiries";
import type { MeBusiness } from "@/lib/api/types";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  redirect: vi.fn(),
}));
const api = vi.hoisted(() => ({ getFirmInquiry: vi.fn(), getBusiness: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ sendReplyAction: vi.fn(), declineInquiryAction: vi.fn() }));
vi.mock("./offerActions", () => ({ saveOfferAction: vi.fn(), sendOfferAction: vi.fn(), withdrawOfferAction: vi.fn() }));

import { InquiryScreen } from "./InquiryScreen";
import { offer } from "./testing";

type Query = Record<string, string>;

function signIn({ isDemo = false, verified = true, status = "approved" as MeBusiness["status"] } = {}) {
  const firm: MeBusiness = {
    id: 5,
    name: "Ресторант Липите",
    category: "venue",
    status,
    my_role: "owner",
    is_listed: status === "approved",
    entitlements: [],
    features: {},
    modules: [],
  };
  session.requireUser.mockResolvedValue({
    user: { email: "f@primer.bg", email_verified: verified },
    businesses: [firm],
    weddings: [],
    kind: "business",
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
}

function inquiry(offers: FirmOffer[] = [], over: Partial<FirmInquiry> = {}): FirmInquiry {
  return {
    id: 9,
    status: "answered",
    created_at: "2026-12-20T09:05:00Z",
    first_reply_at: null,
    inquiry: {
      category: "venue",
      message: "Здравейте",
      event_date: "2099-06-14",
      guests_count: 80,
      city: { slug: "sofia", name: "София" },
      details: {},
    },
    messages: [],
    offers,
    ...over,
  };
}

async function show(data: FirmInquiry, query: Query = {}) {
  api.getFirmInquiry.mockResolvedValue({ ok: true, data });
  return render(await InquiryScreen({ rawFirm: "5", rawInquiry: "9", query }));
}

const link = (key: Parameters<typeof t>[0]) => screen.queryByRole("link", { name: t(key) });
const href = (key: Parameters<typeof t>[0]) => link(key)?.getAttribute("href");
const page = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const BASE = "/moyata-firma/5/zapitvania/9";

const draft = (over: Partial<FirmOffer> = {}) => offer({ status: "draft", sent_at: null, ...over });
const emptyDraft = () =>
  draft({ included: "", final_price: null, deposit_amount: null, performance_date: null, valid_until: null, withdrawal_note: "" });

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.getBusiness.mockResolvedValue({ ok: true, data: { currency: "EUR" } });
});

describe("разделът „Оферта“", () => {
  it("без оферта: „Направете оферта“ към формата", async () => {
    await show(inquiry());
    expect(href("firmInquiries.offer.make")).toBe(`${BASE}?stapka=oferta`);
    // Още няма оферта: връзката горе казва какво има там.
    expect(href("firmInquiries.offer.jumpToMake")).toBe("#oferta");
    expect(link("firmInquiries.offer.jump")).toBeNull();
    document.body.innerHTML = "";
    await show(inquiry([offer()], { status: "offer" }));
    expect(href("firmInquiries.offer.jump")).toBe("#oferta");
  });

  it.each([
    ["пробен профил", { isDemo: true }, "firmInquiries.offer.demo"],
    ["непотвърден имейл", { verified: false }, "firmInquiries.offer.unverified"],
  ] as const)("%s: само гледа — няма нито бутон, нито форма по адрес", async (_name, who, key) => {
    signIn(who);
    for (const data of [inquiry(), inquiry([draft()]), inquiry([offer()])]) {
      for (const stapka of ["", "oferta", "izprati", "ottegli"]) {
        const view = await show(data, stapka ? { stapka } : {});
        // Черновата може да се разгледа (прегледът), но без нищо за натискане.
        const preview = stapka === "izprati" && data.offers[0]?.status === "draft";
        if (!preview) expect(screen.getByText(t(key))).toBeInTheDocument();
        for (const name of ["make", "change", "finish", "previewAndSend", "remove", "withdraw", "preview.send"] as const) {
          expect(link(`firmInquiries.offer.${name}`)).toBeNull();
        }
        expect(screen.queryByRole("button")).toBeNull();
        view.unmount();
      }
    }
  });

  it("отказано запитване: не се прави оферта, и по адрес", async () => {
    await show(inquiry([], { status: "declined" }), { stapka: "oferta" });
    expect(screen.getByText(t("firmInquiries.offer.declinedInquiry"))).toBeInTheDocument();
    expect(link("firmInquiries.offer.make")).toBeNull();
    expect(screen.queryByLabelText(t("firmInquiries.offer.fields.included"))).toBeNull();
  });

  it("пълна чернова: преглед и изпращане, промяна, махане", async () => {
    await show(inquiry([draft()]));
    expect(screen.getByText(t("firmInquiries.offer.state.draftText"))).toBeInTheDocument();
    expect(href("firmInquiries.offer.previewAndSend")).toBe(`${BASE}?stapka=pregled`);
    expect(href("firmInquiries.offer.change")).toBe(`${BASE}?stapka=oferta`);
    expect(href("firmInquiries.offer.remove")).toBe(`${BASE}?stapka=ottegli`);
    expect(link("firmInquiries.offer.withdraw")).toBeNull();
  });

  it("непълна чернова: казва кои полета липсват и води към формата с проверка", async () => {
    await show(inquiry([emptyDraft()]));
    expect(page()).toContain("Остава да попълните: Какво включва офертата, Крайна цена, Капаро");
    expect(href("firmInquiries.offer.finish")).toBe(`${BASE}?stapka=oferta&proverka=1`);
    expect(link("firmInquiries.offer.previewAndSend")).toBeNull();
  });

  it("изпратена: състояние със срока, сумите по формата на сайта, само оттегляне", async () => {
    await show(inquiry([offer()], { status: "offer" }));
    expect(screen.getByText(t("firmInquiries.offer.state.sent"))).toBeInTheDocument();
    expect(page()).toContain("1 март 2099 г.");
    expect(page()).toContain("1 200 €");
    expect(screen.getByText(t("firmInquiries.offer.sentHint"))).toBeInTheDocument();
    expect(href("firmInquiries.offer.withdraw")).toBe(`${BASE}?stapka=ottegli`);
    expect(link("firmInquiries.offer.change")).toBeNull();
    expect(link("firmInquiries.offer.make")).toBeNull();
    expect(page()).not.toMatch(/платен/i);
  });

  it("изтекла и отказана: казва се и пак може да се оттегли", async () => {
    const view = await show(inquiry([offer({ is_expired: true, valid_until: "2020-01-01" })]));
    expect(screen.getByText(t("firmInquiries.offer.state.expired"))).toBeInTheDocument();
    expect(link("firmInquiries.offer.withdraw")).not.toBeNull();
    view.unmount();
    await show(inquiry([offer({ status: "declined", decided_at: "2026-12-22T10:00:00Z" })]));
    expect(screen.getByText(t("firmInquiries.offer.state.declined"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.offer.declinedNext"))).toBeInTheDocument();
    expect(link("firmInquiries.offer.withdraw")).not.toBeNull();
  });

  it("приета: „имате сделка“ с връзка към картона ѝ, нова оферта може", async () => {
    const accepted = offer({ status: "accepted", decided_at: "2026-12-22T10:00:00Z" });
    await show(inquiry([accepted], { status: "accepted", deal: 7 }));
    expect(screen.getByText("Офертата е приета — имате сделка")).toBeInTheDocument();
    expect(href("firmInquiries.offer.dealOpen")).toBe("/moyata-firma/5/sdelki/7");
    expect(page()).not.toContain("Предстои");
    expect(link("firmInquiries.offer.withdraw")).toBeNull();
    expect(href("firmInquiries.offer.makeAgain")).toBe(`${BASE}?stapka=oferta`);
  });

  it.each([[null], [undefined]])("приета без номер на сделка (%s): към списъка „Сделки“", async (deal) => {
    await show(inquiry([offer({ status: "accepted" })], { status: "accepted", deal }));
    expect(href("firmInquiries.offer.dealList")).toBe("/moyata-firma/5/sdelki");
    expect(link("firmInquiries.offer.dealOpen")).toBeNull();
  });

  it("отменена сделка: връзката казва, че е отменена", async () => {
    await show(inquiry([offer({ status: "accepted" })], { status: "accepted", deal_cancelled: true, deal: 7 }));
    expect(href("firmInquiries.offer.dealOpenCancelled")).toBe("/moyata-firma/5/sdelki/7");
    expect(link("firmInquiries.offer.dealOpen")).toBeNull();
  });

  it("отменена сделка: не се казва „имате сделка“ и нова оферта не се предлага", async () => {
    const data = inquiry([offer({ status: "accepted" })], { status: "accepted", deal_cancelled: true });
    await show(data, { stapka: "oferta" });
    // Веднъж горе вместо „Приета оферта“ и веднъж при самата оферта.
    expect(screen.getAllByText(t("firmInquiries.offer.state.cancelled"))).toHaveLength(2);
    expect(screen.queryByText(t("firmInquiries.state.accepted"))).toBeNull();
    expect(screen.queryByText(t("firmInquiries.offer.state.accepted"))).toBeNull();
    expect(link("firmInquiries.offer.makeAgain")).toBeNull();
    expect(screen.queryByLabelText(t("firmInquiries.offer.fields.included"))).toBeNull();
  });

  it("заменена от оферта в друг разговор: не се казва, че тази е в сила", async () => {
    const accepted = offer({ status: "accepted", decided_at: "2026-12-22T10:00:00Z" });
    const view = await show(inquiry([accepted], { status: "accepted", deal: 7, deal_replaced: true }));
    expect(screen.getByText("Приета по-рано — вече е заменена")).toBeInTheDocument();
    expect(screen.queryByText(t("firmInquiries.offer.state.accepted"))).toBeNull();
    expect(screen.getByText(t("firmInquiries.offer.replacedElsewhere"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.offer.replacedNext"))).toBeInTheDocument();
    expect(page()).not.toContain("Досегашната остава в сила");
    expect(href("firmInquiries.offer.dealOpen")).toBe("/moyata-firma/5/sdelki/7");
    view.unmount();
    // С нова чернова и с изпратена нова: в сила са условията по сделката, не офертата тук.
    for (const live of [draft({ id: 2 }), offer({ id: 2 })]) {
      const next = await show(inquiry([live, accepted], { status: "accepted", deal: 7, deal_replaced: true }));
      expect(screen.getByText(t("firmInquiries.offer.currentInForce"))).toBeInTheDocument();
      expect(screen.queryByText(t("firmInquiries.offer.earlierInForce"))).toBeNull();
      next.unmount();
    }
  });

  it("по-ранна приета в същия разговор също се води заменена", async () => {
    await show(inquiry([offer({ id: 2, status: "accepted" }), offer({ id: 1, status: "accepted" })], { status: "accepted", deal: 7 }));
    expect(screen.getAllByText(t("firmInquiries.offer.state.accepted"))).toHaveLength(1);
    expect(screen.getAllByText(t("firmInquiries.offer.state.replaced"))).toHaveLength(1);
  });

  it("оттеглената стои при предишните; махната чернова не се показва", async () => {
    await show(inquiry([offer({ id: 3, status: "withdrawn", sent_at: null }), offer({ id: 2, status: "withdrawn" })]), {
      gotovo: "ottegleno",
    });
    expect(screen.getByText(t("firmInquiries.offer.withdrawStep.done"))).toBeInTheDocument();
    expect(screen.getAllByText(t("firmInquiries.offer.state.withdrawn"))).toHaveLength(1);
    expect(link("firmInquiries.offer.make")).not.toBeNull();
  });

  it("бележката след действие не излиза само защото е в адреса", async () => {
    await show(inquiry([draft()]), { gotovo: "izpratena" });
    expect(screen.queryByText(t("firmInquiries.offer.sendStep.done"))).toBeNull();
  });
});

describe("стъпките", () => {
  it("празна форма: всяко поле има надпис и пояснение; денят на двойката е сложен", async () => {
    await show(inquiry(), { stapka: "oferta" });
    for (const name of ["included", "validUntil", "performance"] as const) {
      expect(screen.getByLabelText(t(`firmInquiries.offer.fields.${name}`))).toHaveAccessibleDescription();
    }
    expect(screen.getByLabelText(t("firmInquiries.offer.form.finalPrice"))).toHaveValue("");
    expect(screen.getByLabelText(t("firmInquiries.offer.fields.performance"))).toHaveValue("2099-06-14");
    expect(document.querySelector('input[name="mode"]')).toHaveValue("create");
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it("проверка на чернова: грешките са вързани с полетата си", async () => {
    await show(inquiry([emptyDraft()]), { stapka: "oferta", proverka: "1" });
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(6);
    expect(screen.getByLabelText(t("firmInquiries.offer.form.deposit"))).toHaveAccessibleDescription(
      expect.stringContaining(t("firmInquiries.offer.invalid.depositRequired")),
    );
    expect(document.querySelector('input[name="mode"]')).toHaveValue("change");
  });

  it("след оттеглена: формата е попълнена от нея и прави нова", async () => {
    await show(inquiry([offer({ status: "withdrawn" })]), { stapka: "oferta" });
    expect(screen.getByLabelText(t("firmInquiries.offer.form.finalPrice"))).toHaveValue("1200");
    expect(screen.getByText(t("firmInquiries.offer.form.prefilled"))).toBeInTheDocument();
    expect(document.querySelector('input[name="mode"]')).toHaveValue("create");
  });

  it("при изпратена оферта адресът на формата и на изпращането не отварят нищо", async () => {
    for (const stapka of ["oferta", "pregled", "izprati"]) {
      const view = await show(inquiry([offer()]), { stapka });
      expect(screen.queryByLabelText(t("firmInquiries.offer.fields.included"))).toBeNull();
      expect(screen.queryByRole("button", { name: t("firmInquiries.offer.sendStep.submit") })).toBeNull();
      view.unmount();
    }
  });

  it("преглед: всичко, което двойката получава, и „Изпратете“ към потвърждение", async () => {
    await show(inquiry([draft({ message: "Радваме се." })]), { stapka: "pregled" });
    expect(screen.getByRole("heading", { level: 2, name: "Оферта от Ресторант Липите" })).toBeInTheDocument();
    for (const text of ["Eight hours and an album.", "Радваме се.", "Free cancellation", "1 200 €", "300 €", "900 €", "14 юни 2099 г."]) {
      expect(page()).toContain(text);
    }
    expect(href("firmInquiries.offer.preview.send")).toBe(`${BASE}?stapka=izprati`);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("потвърждението казва, че изпратената не се променя", async () => {
    await show(inquiry([draft()]), { stapka: "izprati" });
    expect(screen.getByText(t("firmInquiries.offer.sendStep.locked"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmInquiries.offer.sendStep.replaces"))).toBeNull();
    expect(screen.getByRole("button", { name: t("firmInquiries.offer.sendStep.submit") })).toBeInTheDocument();
  });

  it("непълна чернова: изпращане по адрес показва прегледа с липсващото, без бутон", async () => {
    await show(inquiry([emptyDraft()]), { stapka: "izprati" });
    expect(screen.getByText(t("firmInquiries.offer.preview.incomplete"))).toBeInTheDocument();
    expect(link("firmInquiries.offer.preview.send")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("невидима фирма: пише чернова, но не изпраща", async () => {
    signIn({ status: "hidden" });
    const view = await show(inquiry());
    expect(screen.getByText(t("firmInquiries.offer.notVisibleDraft"))).toBeInTheDocument();
    view.unmount();
    await show(inquiry([draft()]), { stapka: "izprati" });
    expect(screen.getByText(t("firmInquiries.offer.preview.notVisible"))).toBeInTheDocument();
    expect(link("firmInquiries.offer.preview.send")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("оттегляне и махане: потвърждение според състоянието", async () => {
    const view = await show(inquiry([offer()]), { stapka: "ottegli" });
    expect(screen.getByText(t("firmInquiries.offer.withdrawStep.sent"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("firmInquiries.offer.withdrawStep.submit") })).toBeInTheDocument();
    view.unmount();
    await show(inquiry([draft()]), { stapka: "ottegli" });
    expect(screen.getByText(t("firmInquiries.offer.withdrawStep.removeText"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("firmInquiries.offer.withdrawStep.removeSubmit") })).toBeInTheDocument();
  });

  it("нова оферта след приета: приетата остава в сила и се казва, че новата ще я замени", async () => {
    const data = inquiry([draft({ id: 2 }), offer({ id: 1, status: "accepted" })], { status: "accepted" });
    let view = await show(data);
    expect(screen.getByText(t("firmInquiries.offer.earlierInForce"))).toBeInTheDocument();
    expect(screen.getByText(t("firmInquiries.offer.state.accepted"))).toBeInTheDocument();
    expect(link("firmInquiries.offer.makeAgain")).toBeNull();
    view.unmount();
    view = await show(data, { stapka: "pregled" });
    // Вноските при нова версия зависят от отбелязаното по сделката — не се обещават.
    expect(page()).not.toContain("със срок");
    view.unmount();
    await show(data, { stapka: "izprati" });
    expect(screen.getByText(t("firmInquiries.offer.sendStep.replaces"))).toBeInTheDocument();
  });

  it.each([
    ["пълна", () => draft({ id: 2 })],
    ["непълна", () => ({ ...emptyDraft(), id: 2 })],
  ])("отменена сделка, %s чернова: не се изпраща и не се променя, и се казва защо", async (_name, make) => {
    const data = inquiry([make(), offer({ id: 1, status: "accepted" })], { status: "accepted", deal_cancelled: true });
    const reason = "Сделката от този разговор е отменена, затова тази чернова не може да се изпрати.";
    const forbidden = () => {
      for (const name of ["change", "finish", "previewAndSend", "preview.send"] as const) {
        expect(link(`firmInquiries.offer.${name}`)).toBeNull();
      }
    };

    let view = await show(data);
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(page()).not.toContain("Остава да попълните");
    expect(href("firmInquiries.offer.look")).toBe(`${BASE}?stapka=pregled`);
    expect(href("firmInquiries.offer.remove")).toBe(`${BASE}?stapka=ottegli`);
    forbidden();
    view.unmount();

    for (const stapka of ["pregled", "izprati"]) {
      view = await show(data, { stapka });
      expect(screen.getByRole("heading", { level: 2, name: "Оферта от Ресторант Липите" })).toBeInTheDocument();
      expect(screen.getByText(reason)).toBeInTheDocument();
      expect(screen.queryByText(t("firmInquiries.offer.preview.lead"))).toBeNull();
      expect(screen.queryByText(t("firmInquiries.offer.preview.incomplete"))).toBeNull();
      forbidden();
      expect(screen.queryByRole("button")).toBeNull();
      view.unmount();
    }

    view = await show(data, { stapka: "oferta", proverka: "1" });
    expect(screen.queryByLabelText(t("firmInquiries.offer.fields.included"))).toBeNull();
    expect(screen.getByText(reason)).toBeInTheDocument();
    view.unmount();

    await show(data, { stapka: "ottegli" });
    expect(screen.getByRole("button", { name: t("firmInquiries.offer.withdrawStep.removeSubmit") })).toBeInTheDocument();
    expect(page()).not.toContain("да започнете нова");
  });

  it.each([
    ["изпратена", {}],
    ["отказана", { status: "declined" as const, decided_at: "2026-12-22T10:00:00Z" }],
    ["изтекла", { is_expired: true, valid_until: "2020-01-01" }],
  ])("отменена сделка, %s оферта: никъде не се обещава нова", async (_name, over) => {
    const data = inquiry([offer({ id: 2, ...over }), offer({ id: 1, status: "accepted" })], {
      status: "accepted",
      deal_cancelled: true,
    });
    const view = await show(data);
    expect(screen.queryByText(t("firmInquiries.offer.declinedNext"))).toBeNull();
    expect(screen.queryByText(t("firmInquiries.offer.expiredNext"))).toBeNull();
    expect(link("firmInquiries.offer.withdraw")).not.toBeNull();
    view.unmount();
    await show(data, { stapka: "ottegli" });
    expect(screen.getByRole("button", { name: t("firmInquiries.offer.withdrawStep.submit") })).toBeInTheDocument();
    expect(page()).not.toContain("можете да направите нова");
  });

  it("капарото е цялата сума: прегледът не обещава остатък от 0", async () => {
    await show(inquiry([draft({ final_price: "2000.00", deposit_amount: "2000.00" })]), { stapka: "pregled" });
    expect(page()).toContain("Ако двойката я приеме, в сделката цялата сума (2 000 €) е капаро без срок.");
    expect(page()).not.toContain("остатъкът");
  });

  it("приета оферта не се оттегля и по адрес", async () => {
    await show(inquiry([offer({ status: "accepted" })], { status: "accepted" }), { stapka: "ottegli" });
    expect(screen.queryByRole("button", { name: t("firmInquiries.offer.withdrawStep.submit") })).toBeNull();
  });
});
