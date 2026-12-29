import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";

const next = vi.hoisted(() => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => next);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({
  createInquiry: vi.fn(),
  decideOffer: vi.fn(),
  loadInquiryLimits: vi.fn(),
  postInquiryMessage: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { acceptOfferAction, declineOfferAction } from "./actions";
import { REFUSAL_CODES, refusalCode } from "./decision";

function form(over: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ wedding: "4", inquiry: "8", offer: "9", firm: "102", ...over })) {
    data.set(key, value);
  }
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("token");
  api.decideOffer.mockResolvedValue({ ok: true, data: {} });
});

describe("приемане и отказ на оферта", () => {
  it("отиват към своя адрес и връщат на офертите с „готово“ за тази оферта", async () => {
    await expect(acceptOfferAction({}, form())).rejects.toThrow(
      "redirect:/moyata-svatba/zapitvania/8/oferti?gotovo=prieta&oferta=9",
    );
    expect(api.decideOffer).toHaveBeenLastCalledWith("token", 4, 8, 9, "accept");
    await expect(declineOfferAction({}, form())).rejects.toThrow(
      "redirect:/moyata-svatba/zapitvania/8/oferti?gotovo=otkazana&oferta=9",
    );
    expect(api.decideOffer).toHaveBeenLastCalledWith("token", 4, 8, 9, "decline");
    expect(next.refresh).toHaveBeenCalled();
  });

  it("без вход, в пробния профил и с подправена форма заявка изобщо не се прави", async () => {
    session.getSession.mockResolvedValue(null);
    expect((await acceptOfferAction({}, form())).message).toBe(t("errors.signInNeeded"));
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await declineOfferAction({}, form())).message).toBe(t("errors.demoReadOnly"));
    session.getSession.mockResolvedValue({ isDemo: false });
    expect((await acceptOfferAction({}, form({ offer: "9/../10" }))).message).toBe(t("errors.generic"));
    expect(api.decideOffer).not.toHaveBeenCalled();
  });

  it.each(REFUSAL_CODES)("отказ „%s“ — връща на офертите с обяснение; има текст и в общия речник", async (code) => {
    api.decideOffer.mockResolvedValue({ ok: false, status: 400, code });
    await expect(acceptOfferAction({}, form())).rejects.toThrow(
      `redirect:/moyata-svatba/zapitvania/8/oferti?greshka=${code}`,
    );
    expect(next.updateTag).toHaveBeenCalledWith("firm-102");
    const general = errorMessage({ ok: false, status: 400, code });
    expect(general).not.toBe(t("errors.checkFields"));
    expect(general).toMatch(/[а-я]/);
    expect(t(`inquiries.compare.refusals.${code}`)).toMatch(/[а-я]/);
  });

  it.each([
    [{ status: 400 }, t("inquiries.compare.refusals.notDone")],
    [{ status: 403 }, t("inquiries.compare.refusals.rights")],
    [{ status: 403, code: "email_not_verified" }, t("errors.emailNotVerified")],
    [{ status: 403, code: "demo_read_only" }, t("errors.demoReadOnly")],
    [{ status: 404 }, t("inquiries.compare.refusals.gone")],
    [{ status: 429 }, t("errors.throttled")],
    [{ status: 0, code: "unreachable" }, t("errors.unreachable")],
  ])("друг отказ %o — остава на стъпката, на български", async (failure, message) => {
    api.decideOffer.mockResolvedValue({ ok: false, ...failure });
    expect(await acceptOfferAction({}, form())).toMatchObject({ ok: false, message });
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it("от адреса на страницата се приема само познат код", () => {
    expect(refusalCode("offer_expired")).toBe("offer_expired");
    for (const value of ["demo_read_only", "<b>", ["offer_expired"], undefined]) expect(refusalCode(value)).toBeNull();
  });
});
