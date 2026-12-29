// @vitest-environment node
// „Нова сватба“, попълнена от отговорите на въпросите за сватбата.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";

vi.mock("next/navigation", () => ({
  redirect: (to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
const api = vi.hoisted(() => ({ createWedding: vi.fn(), updateWedding: vi.fn() }));
vi.mock("@/lib/api", () => api);
vi.mock("@/lib/session", () => ({ getSession: async () => ({ kind: "personal" }), getAccessToken: async () => "at" }));
const draft = vi.hoisted(() => ({ clearSetupDraft: vi.fn(), draftWasSent: vi.fn() }));
vi.mock("../setup/draft", () => draft);

import { createWeddingAction } from "./actions";

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  api.createWedding.mockResolvedValue({ ok: true, data: {} });
  draft.draftWasSent.mockResolvedValue(false);
});

describe("createWeddingAction", () => {
  it.each([
    ["от устройството", "device", false, 1],
    // Поправените на устройството не са влезли в сватбата: не се трият мълчаливо.
    ["от чакащите в профила, на устройството има други", "profile", false, 0],
    ["от чакащите в профила, на устройството са същите", "profile", true, 1],
  ])("%s: казва, че са запазени, а копието на устройството…", async (_name, source, sent, cleared) => {
    draft.draftWasSent.mockResolvedValue(sent);
    const data = form({ title: "А и Б", when: "unknown", from_answers: source });
    await expect(createWeddingAction(initialFormState, data)).rejects.toThrow("REDIRECT:/moyata-svatba?gotovo=zapazeni");
    expect(draft.clearSetupDraft).toHaveBeenCalledTimes(cleared);
  });

  it("обикновената нова сватба не пипа отговорите", async () => {
    await expect(createWeddingAction(initialFormState, form({ title: "А и Б" }))).rejects.toThrow("REDIRECT:/moyata-svatba");
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
  });

  it("минал ден от отговорите не ражда сватба; написаното остава", async () => {
    const data = form({ title: "А и Б", when: "exact", date: "2001-05-05", from_answers: "device" });
    const state = await createWeddingAction(initialFormState, data);
    expect(state.fieldErrors?.date).toBe(t("wedding.ranges.chosen.past"));
    expect(state.values?.date).toBe("2001-05-05");
    expect(api.createWedding).not.toHaveBeenCalled();
  });
});
