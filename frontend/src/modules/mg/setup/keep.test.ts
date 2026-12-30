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
    ["фирма", session({ kind: "business" }), 1],
    ["пробен профил", session({ isDemo: true }), 1],
    ["без профил", null, 0],
  ])("%s: сватба не се прави, отговорите остават, желанието за запазване пада", async (_name, value, dropped) => {
    expect(await weddingAfterSignIn(value, true)).toBeNull();
    nothingAsked();
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    expect(draft.dropSaveIntent).toHaveBeenCalledTimes(dropped);
  });

  it("приел е покана: сватба не се прави и се казва за общата, дори своята да е от същите отговори", async () => {
    draft.draftWasSent.mockResolvedValue(true);
    const both = session({ state: "saved" });
    both.weddings = [
      { id: 1, my_role: "owner", date: null },
      { id: 2, my_role: "partner", date: "2099-06-14" },
    ] as Session["weddings"];
    expect(await weddingAfterSignIn(both, true)).toBe("/moyata-svatba?gotovo=ima-svatba");
    nothingAsked();
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
  });

  it("вече запазени и пратени оттук, без отметка: нищо не се трие — може да са други отговори", async () => {
    draft.draftWasSent.mockResolvedValue(true);
    expect(await weddingAfterSignIn(session({ state: "saved", weddings: 1 }), false)).toBeNull();
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    expect(draft.dropSaveIntent).toHaveBeenCalled();
    nothingAsked();
  });

  it("вече запазени, пратени оттук и с отметка: не се трият и се отваря сватбата", async () => {
    // Втора регистрация със същия, зает имейл: пратените отговори не са влезли в никой профил.
    draft.draftWasSent.mockResolvedValue(true);
    expect(await weddingAfterSignIn(session({ state: "saved", weddings: 1 }), true)).toBe("/moyata-svatba");
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    expect(draft.dropSaveIntent).toHaveBeenCalled();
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

  it("чакащи в профила, но поправени на устройството: сватбата става от поправените", async () => {
    expect(await weddingAfterSignIn(session({ state: "waiting" }), true)).toBe("/moyata-svatba?gotovo=zapazeni");
    expect(api.createWedding).toHaveBeenCalledWith("at", { title: "Калина и Стоян", city: "ruse" });
  });

  it("чакащи в профила, а тези на устройството са пратени с втора регистрация: пак печелят те", async () => {
    draft.draftWasSent.mockResolvedValue(true);
    expect(await weddingAfterSignIn(session({ state: "waiting" }), true)).toBe("/moyata-svatba?gotovo=zapazeni");
    expect(api.createWedding).toHaveBeenCalledTimes(1);
    expect(draft.clearSetupDraft).toHaveBeenCalled();
  });

  it.each([
    ["минал ден", { when: { kind: "date", date: "2001-05-05" } }, "&pole=date"],
    ["минал период", { when: { kind: "period", from: "2001-05-05", to: "2001-06-05" } }, "&pole=date_from"],
    ["минал сезон", { when: { kind: "seasons", seasons: ["summer"], year: 2001 } }, "&pole=date_choices"],
    ["затворен град", { city: "pernik" }, "&pole=city"],
    ["само едно име", { groom: null }, ""],
    ["няма какво да се запази", { bride: null, groom: null, city: null, guestsFrom: 80 }, ""],
  ])("чакащи в профила, а на устройството: %s — формата, вместо сватба без този отговор", async (_name, answers, field) => {
    draft.readSetupDraft.mockResolvedValue({ ...EMPTY_ANSWERS, bride: "Калина", groom: "Стоян", city: "ruse", ...answers });
    expect(await weddingAfterSignIn(session({ state: "waiting" }), true)).toBe(`/moyata-svatba?gotovo=proverete${field}`);
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    nothingAsked();
  });

  it.each([
    ["само едно име и само „от“ за гостите", { groom: null, guestsFrom: 80 }, ""],
    ["минал ден", { when: { kind: "date", date: "2001-05-05" } }, "&pole=date"],
  ])("нищо не чака в профила, а на устройството: %s — формата, нищо не се губи", async (_name, answers, field) => {
    draft.readSetupDraft.mockResolvedValue({ ...EMPTY_ANSWERS, bride: "Калина", groom: "Стоян", city: "ruse", ...answers });
    for (const sent of [false, true]) {
      draft.draftWasSent.mockResolvedValue(sent);
      expect(await weddingAfterSignIn(session(), true)).toBe(`/moyata-svatba?gotovo=proverete${field}`);
    }
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    nothingAsked();
  });

  it.each([
    ["непотвърден", session({ verified: false })],
    ["непотвърден с чакащи", session({ verified: false, state: "waiting" })],
  ])("%s: нищо не се прави", async (_name, value) => {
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
