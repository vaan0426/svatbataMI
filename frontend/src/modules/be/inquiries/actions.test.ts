import { beforeEach, describe, expect, it, vi } from "vitest";

const next = vi.hoisted(() => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => next);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({ createInquiry: vi.fn(), loadInquiryLimits: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { sendInquiryAction } from "./actions";

function form(message = "Здравейте"): FormData {
  const data = new FormData();
  data.set("wedding", "4");
  data.set("category", "venue");
  data.set("message", message);
  data.append("firm", "12");
  data.append("firm", "15");
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("token");
  api.loadInquiryLimits.mockResolvedValue({ firms_per_inquiry: 5, firms_per_kind: 10, firms_per_day: 15 });
  api.createInquiry.mockResolvedValue({ ok: true, data: { id: 3 } });
});

describe("изпращането на запитване", () => {
  it("след успех — към запитванията с бележката „готово“", async () => {
    await expect(sendInquiryAction({}, form())).rejects.toThrow(
      "redirect:/moyata-svatba/zapitvania?gotovo=zapitvane",
    );
    expect(api.createInquiry).toHaveBeenCalledWith("token", 4, {
      category: "venue",
      message: "Здравейте",
      event_date: null,
      guests_count: null,
      businesses: [12, 15],
    });
  });

  it("без вход и в пробния профил заявка към сървъра изобщо не се прави", async () => {
    session.getSession.mockResolvedValue(null);
    expect((await sendInquiryAction({}, form())).ok).toBe(false);
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await sendInquiryAction({}, form())).message).toContain("пробния профил");
    expect(api.createInquiry).not.toHaveBeenCalled();
  });

  it("сгрешена форма не стига до сървъра", async () => {
    const state = await sendInquiryAction({}, form(""));
    expect(state.fieldErrors?.message).toBeDefined();
    expect(api.createInquiry).not.toHaveBeenCalled();
  });

  it("отказ заради фирма опреснява страниците на избраните фирми", async () => {
    api.createInquiry.mockResolvedValue({ ok: false, status: 400, fieldErrors: { businesses: ["x"] } });
    const state = await sendInquiryAction({}, form());
    expect(state.fieldErrors?.businesses).toContain("вече не може да получи запитване");
    expect(state.values?.message).toBe("Здравейте");
    expect(next.updateTag.mock.calls).toEqual([["firm-12"], ["firm-15"]]);
    expect(next.refresh).toHaveBeenCalled();
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it("отказ заради граница не чете нищо наново", async () => {
    api.createInquiry.mockResolvedValue({
      ok: false,
      status: 400,
      code: "inquiry_day_limit",
      fieldErrors: { businesses: ["x"] },
    });
    expect((await sendInquiryAction({}, form())).fieldErrors?.businesses).toContain("най-много 15 фирми");
    expect(next.updateTag).not.toHaveBeenCalled();
  });
});
