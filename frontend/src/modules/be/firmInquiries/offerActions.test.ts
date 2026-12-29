import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";

const api = vi.hoisted(() => ({
  createFirmOffer: vi.fn(),
  changeFirmOffer: vi.fn(),
  sendFirmOffer: vi.fn(),
  withdrawFirmOffer: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);

import { saveOfferAction, sendOfferAction, withdrawOfferAction } from "./offerActions";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const IDS = { firm: "5", inquiry: "9" };
const FULL = {
  included: "Всичко",
  final_price: "1200",
  deposit_amount: "300",
  performance_date: "2099-06-14",
  valid_until: "2099-03-01",
  withdrawal_note: "До 30 дни преди датата.",
  message: "",
};
const save = (fields: Record<string, string> = {}) => saveOfferAction({}, form({ ...IDS, mode: "create", then: "stay", ...fields }));
const send = () => sendOfferAction({}, form(IDS));
const withdraw = (extra: Record<string, string> = {}) => withdrawOfferAction({}, form({ ...IDS, ...extra }));

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("at");
  for (const call of Object.values(api)) call.mockResolvedValue({ ok: true, data: {} });
});

describe("кой стига до сървъра", () => {
  it("без вход и в пробния профил нищо не се прави", async () => {
    for (const [who, message] of [
      [{ isDemo: true }, t("firmInquiries.offer.demo")],
      [null, t("errors.signInNeeded")],
    ] as const) {
      session.getSession.mockResolvedValue(who);
      expect((await save(FULL)).message).toBe(message);
      expect((await send()).message).toBe(message);
      expect((await withdraw()).message).toBe(message);
    }
    for (const call of Object.values(api)) expect(call).not.toHaveBeenCalled();
  });

  it("подправени номера не стигат до сървъра", async () => {
    expect((await save({ firm: "5/../6" })).message).toBe(t("errors.generic"));
    expect((await saveOfferAction({}, form({ firm: "5" }))).message).toBe(t("errors.generic"));
    for (const call of Object.values(api)) expect(call).not.toHaveBeenCalled();
  });
});

describe("черновата", () => {
  it("нова (и празна) се прави с POST, съществуваща — с PATCH; бележка след записа", async () => {
    const state = await save();
    expect(state).toMatchObject({ ok: true, message: t("firmInquiries.offer.form.saved") });
    expect(api.createFirmOffer).toHaveBeenCalledWith("at", 5, 9, {
      included: "",
      final_price: null,
      deposit_amount: null,
      performance_date: null,
      valid_until: null,
      withdrawal_note: "",
      message: "",
    });
    await save({ mode: "change", final_price: "99,9" });
    expect(api.changeFirmOffer).toHaveBeenCalledWith("at", 5, 9, expect.objectContaining({ final_price: "99.9" }));
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("грешна сума: не се записва нищо и се казва при полето", async () => {
    const state = await save({ final_price: "abc", included: "Текст" });
    expect(state.message).toBe(t("firmInquiries.offer.form.notSaved"));
    expect(state.fieldErrors).toEqual({ final_price: t("firmInquiries.offer.invalid.money") });
    expect(state.values).toMatchObject({ final_price: "abc", included: "Текст" });
    expect(api.createFirmOffer).not.toHaveBeenCalled();
  });

  it("„напред“ с липсващи полета: черновата се запазва, всяко липсващо е назовано, никъде не се отива", async () => {
    const state = await save({ then: "preview", included: "Всичко" });
    expect(api.createFirmOffer).toHaveBeenCalled();
    expect(cache.refresh).toHaveBeenCalled();
    expect(state.message).toBe(t("firmInquiries.offer.form.savedIncomplete"));
    expect(Object.keys(state.fieldErrors ?? {})).toEqual([
      "final_price",
      "deposit_amount",
      "performance_date",
      "valid_until",
      "withdrawal_note",
    ]);
    expect(api.sendFirmOffer).not.toHaveBeenCalled();
  });

  it("„напред“ с всичко попълнено: към прегледа, без да изпраща", async () => {
    await expect(save({ ...FULL, then: "preview" })).rejects.toThrow("redirect:/moyata-firma/5/zapitvania/9?stapka=pregled");
    expect(api.sendFirmOffer).not.toHaveBeenCalled();
  });

  it("отказ от сървъра: изречение на български, написаното остава", async () => {
    api.createFirmOffer.mockResolvedValue(toFailure(400, { detail: "There is already…", code: "offer_exists" }));
    const state = await save({ ...FULL, then: "preview" });
    expect(state.message).toBe(t("firmInquiries.offer.refusal.exists"));
    expect(state.values).toMatchObject({ included: "Всичко" });
  });
});

// „Назад“ на телефона показва пазената от Next страница. Без refresh() преди redirect тя е
// отпреди записа: старата форма презаписва новата чернова, а изпратената пак има „Да, изпратете“.
describe("преди всяко пренасочване пазените за „назад“ страници се изчистват", () => {
  const refreshedFirst = () => {
    expect(cache.refresh).toHaveBeenCalled();
    expect(navigation.redirect).toHaveBeenCalled();
    expect(cache.refresh.mock.invocationCallOrder[0]!).toBeLessThan(navigation.redirect.mock.invocationCallOrder[0]!);
  };

  it.each(["create", "change"])("от формата към прегледа (%s)", async (mode) => {
    await expect(save({ ...FULL, mode, then: "preview" })).rejects.toThrow("stapka=pregled");
    refreshedFirst();
  });

  it("след изпращане", async () => {
    await expect(send()).rejects.toThrow("gotovo=izpratena");
    refreshedFirst();
  });

  it("към формата, когато сървърът назове липсващи полета", async () => {
    api.sendFirmOffer.mockResolvedValue(toFailure(400, { valid_until: ["This day has already passed."] }));
    await expect(send()).rejects.toThrow("proverka=1");
    refreshedFirst();
  });

  it("след оттегляне и след махане на чернова", async () => {
    for (const extra of [{}, { draft: "1" }] as Record<string, string>[]) {
      vi.clearAllMocks();
      await expect(withdraw(extra)).rejects.toThrow("gotovo=");
      refreshedFirst();
    }
  });
});

describe("изпращане и оттегляне", () => {
  it("след изпращане — обратно към запитването с бележка", async () => {
    await expect(send()).rejects.toThrow("redirect:/moyata-firma/5/zapitvania/9?gotovo=izpratena#oferta");
    expect(api.sendFirmOffer).toHaveBeenCalledWith("at", 5, 9);
  });

  it("сървърът назовава липсващи полета → към формата с проверка", async () => {
    api.sendFirmOffer.mockResolvedValue(toFailure(400, { valid_until: ["This day has already passed."] }));
    await expect(send()).rejects.toThrow("redirect:/moyata-firma/5/zapitvania/9?stapka=oferta&proverka=1");
  });

  it("друг отказ остава на стъпката", async () => {
    api.sendFirmOffer.mockResolvedValue(toFailure(400, { detail: "x", code: "firm_not_available" }));
    expect((await send()).message).toBe(t("firmInquiries.offer.refusal.notVisible"));
    api.withdrawFirmOffer.mockResolvedValue(toFailure(400, { detail: "x", code: "offer_accepted" }));
    expect((await withdraw()).message).toBe(t("firmInquiries.offer.refusal.accepted"));
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it("оттегляне и махане на чернова имат различна бележка", async () => {
    await expect(withdraw()).rejects.toThrow("redirect:/moyata-firma/5/zapitvania/9?gotovo=ottegleno#oferta");
    await expect(withdraw({ draft: "1" })).rejects.toThrow("redirect:/moyata-firma/5/zapitvania/9?gotovo=mahnata#oferta");
  });
});
