// @vitest-environment node
// След вход: кога отговорите от устройството стават сватба.
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Session } from "@/lib/session";

const api = vi.hoisted(() => ({ createWedding: vi.fn(), getCities: vi.fn() }));
vi.mock("@/lib/api", () => api);
vi.mock("@/lib/session", () => ({ getAccessToken: async () => "at" }));
const draft = vi.hoisted(() => ({
  clearSetupDraft: vi.fn(),
  draftWasSent: vi.fn(),
  dropSaveIntent: vi.fn(),
  readSetupDraft: vi.fn(),
}));
vi.mock("./draft", () => draft);

import { EMPTY_ANSWERS } from "./answers";
import { weddingAfterSignIn } from "./keep";

function session(more: { kind?: "business"; isDemo?: boolean; state?: "saved" | "waiting"; verified?: boolean; weddings?: number } = {}) {
  return {
    user: { email_verified: more.verified ?? true, wedding_answers: more.state ?? "" },
    weddings: Array.from({ length: more.weddings ?? 0 }, (_, id) => ({ id })),
    kind: more.kind ?? "personal",
    isDemo: more.isDemo ?? false,
  } as unknown as Session;
}

beforeEach(() => {
  vi.clearAllMocks();
  draft.draftWasSent.mockResolvedValue(false);
  draft.readSetupDraft.mockResolvedValue({ ...EMPTY_ANSWERS, bride: "Калина", groom: "Стоян", city: "ruse" });
  api.getCities.mockResolvedValue({ ok: true, data: [{ slug: "ruse" }] });
  api.createWedding.mockResolvedValue({ ok: true, data: {} });
});

const nothingAsked = () => expect(api.createWedding).not.toHaveBeenCalled();

describe("weddingAfterSignIn", () => {
  it("прави сватбата, чисти устройството и води към „Моята сватба“", async () => {
    expect(await weddingAfterSignIn(session(), true)).toBe("/moyata-svatba?gotovo=zapazeni");
    expect(api.createWedding).toHaveBeenCalledWith("at", { title: "Калина и Стоян", city: "ruse" });
    expect(draft.clearSetupDraft).toHaveBeenCalled();
  });

  it.each([
    ["фирма", session({ kind: "business" })],
    ["пробен профил", session({ isDemo: true })],
    ["без профил", null],
  ])("%s: нищо не се чете и не се пипа", async (_name, value) => {
    expect(await weddingAfterSignIn(value, true)).toBeNull();
    nothingAsked();
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    expect(draft.dropSaveIntent).not.toHaveBeenCalled();
  });

  it("вече запазени и пратени оттук: само копието на устройството се маха", async () => {
    draft.draftWasSent.mockResolvedValue(true);
    expect(await weddingAfterSignIn(session({ state: "saved", weddings: 1 }), false)).toBeNull();
    expect(draft.clearSetupDraft).toHaveBeenCalled();
    nothingAsked();
  });

  it("вече запазени, но тези отговори не са пращани: не се трият мълчаливо", async () => {
    expect(await weddingAfterSignIn(session({ state: "saved", weddings: 1 }), true)).toBe("/moyata-svatba?gotovo=ima-svatba");
    expect(await weddingAfterSignIn(session({ state: "saved", weddings: 1 }), false)).toBeNull();
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    nothingAsked();
  });

  it("махната отметка: нищо, само намерението пада", async () => {
    expect(await weddingAfterSignIn(session(), false)).toBeNull();
    expect(draft.dropSaveIntent).toHaveBeenCalled();
    nothingAsked();
  });

  it("вече има сватба: не се прави втора", async () => {
    expect(await weddingAfterSignIn(session({ weddings: 1 }), true)).toBe("/moyata-svatba?gotovo=ima-svatba");
    nothingAsked();
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
  });

  it.each([session({ verified: false }), session({ state: "waiting" })])("непотвърден или чакащи в профила", async (value) => {
    expect(await weddingAfterSignIn(value, true)).toBeNull();
    nothingAsked();
  });

  it("отказ: отговорите остават и се посочва само познато поле", async () => {
    api.createWedding.mockResolvedValue({ ok: false, status: 400, fieldErrors: { city: ["x"] } });
    expect(await weddingAfterSignIn(session(), true)).toBe("/moyata-svatba?gotovo=proverete&pole=city");
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    api.createWedding.mockResolvedValue({ ok: false, status: 400, fieldErrors: { "<script>": ["x"] } });
    expect(await weddingAfterSignIn(session(), true)).toBe("/moyata-svatba?gotovo=proverete");
  });
});
