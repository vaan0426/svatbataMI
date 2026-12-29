import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";

const api = vi.hoisted(() => ({ sendFirmMessage: vi.fn(), declineFirmInquiry: vi.fn() }));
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

import { declineInquiryAction, sendReplyAction } from "./actions";
import { parseReply, REPLY_MAX } from "./reply";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const IDS = { firm: "5", inquiry: "9" };
const reply = (text: string, ids: Record<string, string> = IDS) => sendReplyAction({}, form({ ...ids, text }));
const decline = (ids: Record<string, string> = IDS) => declineInquiryAction({}, form(ids));

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("at");
  api.sendFirmMessage.mockResolvedValue({ ok: true, data: {} });
  api.declineFirmInquiry.mockResolvedValue({ ok: true, data: {} });
});

describe("проверката на отговора", () => {
  it("новият ред от браузъра се брои за един знак, а краищата се чистят", () => {
    expect(parseReply(form({ text: "  Добър ден!\r\nДа.  " }))).toEqual({ ok: true, text: "Добър ден!\nДа." });
    const long = `${"а".repeat(REPLY_MAX - 2)}\r\nб`;
    expect(parseReply(form({ text: long })).ok).toBe(true);
    // Емоджито е един знак, както го брои сървърът.
    expect(parseReply(form({ text: "😀".repeat(REPLY_MAX) })).ok).toBe(true);
  });

  it.each([
    ["празно", "   ", "firmInquiries.reply.required"],
    ["твърде дълго", "а".repeat(REPLY_MAX + 1), "firmInquiries.reply.tooLong"],
  ] as const)("%s: грешка при полето, написаното остава, сървърът не се пита", async (_name, text, key) => {
    const state = await reply(text);
    expect(state.fieldErrors).toEqual({ text: t(key) });
    expect(state.values).toEqual({ text });
    expect(api.sendFirmMessage).not.toHaveBeenCalled();
  });
});

describe("кой стига до сървъра", () => {
  it("без вход и в пробния профил нищо не се праща", async () => {
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await reply("Здравейте")).message).toBe(t("firmInquiries.reply.demo"));
    expect((await decline()).message).toBe(t("firmInquiries.reply.demo"));
    session.getSession.mockResolvedValue(null);
    expect((await reply("Здравейте")).message).toBe(t("errors.signInNeeded"));
    expect((await decline()).message).toBe(t("errors.signInNeeded"));
    expect(api.sendFirmMessage).not.toHaveBeenCalled();
    expect(api.declineFirmInquiry).not.toHaveBeenCalled();
  });

  it("подправени номера не стигат до сървъра", async () => {
    for (const ids of [{ firm: "5/../6", inquiry: "9" }, { firm: "5", inquiry: "0" }, { firm: "5" }]) {
      expect((await reply("Здравейте", ids as Record<string, string>)).message).toBe(t("errors.generic"));
      expect((await decline(ids as Record<string, string>)).message).toBe(t("errors.generic"));
    }
    expect(api.sendFirmMessage).not.toHaveBeenCalled();
  });
});

describe("отговорът на сървъра", () => {
  it("изпратено: екранът се опреснява и полето остава празно", async () => {
    const state = await reply("Свободни сме.");
    expect(api.sendFirmMessage).toHaveBeenCalledWith("at", 5, 9, "Свободни сме.");
    expect(state).toEqual({ ok: true, message: t("firmInquiries.reply.sent") });
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("отказано: към запитването с бележка", async () => {
    await expect(decline()).rejects.toThrow("redirect:/moyata-firma/5/zapitvania/9?gotovo=otkazano");
    expect(api.declineFirmInquiry).toHaveBeenCalledWith("at", 5, 9);
  });

  it("отказано: пазените за „назад“ страници се изчистват преди пренасочването", async () => {
    await expect(decline()).rejects.toThrow("redirect:");
    expect(cache.refresh).toHaveBeenCalled();
    expect(cache.refresh.mock.invocationCallOrder[0]!).toBeLessThan(navigation.redirect.mock.invocationCallOrder[0]!);
  });

  it.each([
    [400, { code: "firm_not_available", detail: "Couples do not see your page now." }, "firmInquiries.refusal.notVisible"],
    [400, { code: "inquiry_declined", detail: "This inquiry has been declined." }, "firmInquiries.refusal.declined"],
    [400, { code: "offer_accepted", detail: "The couple has accepted your offer." }, "firmInquiries.refusal.accepted"],
    [403, { code: "email_not_verified" }, "errors.emailNotVerified"],
    [403, { code: "demo_read_only" }, "errors.demoReadOnly"],
    [404, { detail: "Not found." }, "errors.notFound"],
    [429, { detail: "Request was throttled." }, "errors.throttled"],
  ] as const)("отказ %s %o: на български, без думите на сървъра", async (status, body, key) => {
    api.sendFirmMessage.mockResolvedValue(toFailure(status, body));
    api.declineFirmInquiry.mockResolvedValue(toFailure(status, body));
    const sent = await reply("Здравейте");
    expect(sent).toMatchObject({ ok: false, message: t(key), values: { text: "Здравейте" } });
    expect((await decline()).message).toBe(t(key));
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(navigation.redirect).not.toHaveBeenCalled();
  });
});
