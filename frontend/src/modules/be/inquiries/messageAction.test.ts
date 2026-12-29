import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const next = vi.hoisted(() => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => next);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({ createInquiry: vi.fn(), loadInquiryLimits: vi.fn(), postInquiryMessage: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { sendMessageAction } from "./actions";

function form(text = "  Свободни ли сте?\r\nПоздрави  ", over: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ wedding: "4", inquiry: "8", recipient: "21", text, ...over })) {
    data.set(key, value);
  }
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("token");
  api.postInquiryMessage.mockResolvedValue({ ok: true, data: {} });
});

describe("репликата до една фирма", () => {
  it("отива само до нея, страницата се чете наново и се отваря при същата фирма", async () => {
    await expect(sendMessageAction({}, form())).rejects.toThrow(
      "redirect:/moyata-svatba/zapitvania/8?gotovo=replika&firma=21#posledno-21",
    );
    expect(api.postInquiryMessage).toHaveBeenCalledWith("token", 4, 8, 21, "Свободни ли сте?\nПоздрави");
    expect(next.refresh).toHaveBeenCalled();
  });

  it("без вход и в пробния профил заявка изобщо не се прави", async () => {
    session.getSession.mockResolvedValue(null);
    expect((await sendMessageAction({}, form())).message).toBe(t("errors.signInNeeded"));
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await sendMessageAction({}, form())).message).toBe(t("errors.demoReadOnly"));
    expect(api.postInquiryMessage).not.toHaveBeenCalled();
  });

  it("празна, твърде дълга и подправена форма не стигат до сървъра; написаното остава", async () => {
    expect((await sendMessageAction({}, form("   "))).fieldErrors?.text).toBe(t("inquiries.talk.errors.message"));
    const long = await sendMessageAction({}, form("а".repeat(4001)));
    expect(long.fieldErrors?.text).toBe(t("inquiries.talk.errors.tooLong"));
    expect(long.values?.text).toHaveLength(4001);
    const bad = await sendMessageAction({}, form("Здравейте", { recipient: "../5" }));
    expect(bad.message).toBe(t("errors.generic"));
    expect(api.postInquiryMessage).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 400, fieldErrors: { text: ["x"] } }, t("inquiries.talk.errors.notSent")],
    [{ status: 403 }, t("inquiries.talk.errors.rights")],
    [{ status: 403, code: "email_not_verified" }, t("errors.emailNotVerified")],
    [{ status: 403, code: "demo_read_only" }, t("errors.demoReadOnly")],
    [{ status: 404 }, t("inquiries.talk.errors.gone")],
    [{ status: 429 }, t("errors.throttled")],
    [{ status: 0, code: "unreachable" }, t("errors.unreachable")],
  ])("отказ на сървъра %o — на български, без пренасочване", async (failure, message) => {
    api.postInquiryMessage.mockResolvedValue({ ok: false, ...failure });
    const state = await sendMessageAction({}, form("Здравейте"));
    expect(state).toMatchObject({ ok: false, message, values: { text: "Здравейте" } });
    expect(navigation.redirect).not.toHaveBeenCalled();
  });
});
