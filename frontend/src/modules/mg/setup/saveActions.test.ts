// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
const api = vi.hoisted(() => ({ deleteWeddingAnswers: vi.fn(), lettersAreSent: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSessionState: vi.fn(), getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("../../be/search/lists", () => ({ loadSearchLists: async () => ({ cities: [{ slug: "ruse" }], kinds: [] }) }));
const draft = vi.hoisted(() => ({ readSetupDraft: vi.fn(), markDraftToSave: vi.fn(), clearSetupDraft: vi.fn() }));
vi.mock("./draft", () => draft);

import { EMPTY_ANSWERS } from "./answers";
import { forgetAnswersAction, saveToProfileAction } from "./saveActions";

const form = (to: string) => {
  const data = new FormData();
  data.set("to", to);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  session.getSessionState.mockResolvedValue({ status: "signed-out" });
  session.getAccessToken.mockResolvedValue("at");
  draft.readSetupDraft.mockResolvedValue({ ...EMPTY_ANSWERS, city: "ruse" });
  api.lettersAreSent.mockResolvedValue(true);
});

describe("saveToProfileAction", () => {
  it.each([
    ["register", "/registracia"],
    ["signin", "/vhod"],
  ])("%s: бележи намерението и отваря страницата", async (to, address) => {
    await expect(saveToProfileAction(form(to))).rejects.toThrow(`REDIRECT:${address}`);
    expect(draft.markDraftToSave).toHaveBeenCalled();
  });

  it("без писма няма регистрация и нищо не се бележи; входът работи", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    await expect(saveToProfileAction(form("register"))).rejects.toThrow("REDIRECT:/zapochnete?stapka=pregled");
    expect(draft.markDraftToSave).not.toHaveBeenCalled();
    await expect(saveToProfileAction(form("signin"))).rejects.toThrow("REDIRECT:/vhod");
  });

  it("чуждо „накъде“ и празни отговори връщат към прегледа", async () => {
    await expect(saveToProfileAction(form("https://evil.example"))).rejects.toThrow("REDIRECT:/zapochnete?stapka=pregled");
    draft.readSetupDraft.mockResolvedValue(null);
    await expect(saveToProfileAction(form("register"))).rejects.toThrow("REDIRECT:/zapochnete?stapka=pregled");
    expect(draft.markDraftToSave).not.toHaveBeenCalled();
  });

  it("влязъл човек не бележи нищо", async () => {
    session.getSessionState.mockResolvedValue({ status: "signed-in", session: { kind: "business", weddings: [] } });
    await expect(saveToProfileAction(form("register"))).rejects.toThrow("REDIRECT:/moyata-firma");
    expect(draft.markDraftToSave).not.toHaveBeenCalled();
  });
});

describe("forgetAnswersAction", () => {
  it("трие от устройството и от профила", async () => {
    session.getSession.mockResolvedValue({ kind: "personal", isDemo: false });
    await expect(forgetAnswersAction()).rejects.toThrow("REDIRECT:/moyata-svatba");
    expect(draft.clearSetupDraft).toHaveBeenCalled();
    expect(api.deleteWeddingAnswers).toHaveBeenCalledWith("at");
  });

  it("пробният профил не пита сървъра", async () => {
    session.getSession.mockResolvedValue({ kind: "personal", isDemo: true });
    await expect(forgetAnswersAction()).rejects.toThrow("REDIRECT:/moyata-svatba");
    expect(api.deleteWeddingAnswers).not.toHaveBeenCalled();
  });
});
