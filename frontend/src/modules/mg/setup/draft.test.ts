// @vitest-environment node
// Бисквитката с отговорите: единственото място, което я чете, пише и изтрива.
import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn() }));
const headerValues = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => jar,
  headers: async () => ({ get: (name: string) => headerValues.get(name) ?? null }),
}));

import { EMPTY_ANSWERS, type SetupAnswers, type SetupWhen } from "./answers";
import {
  clearSetupDraft,
  decodeDraft,
  draftWasSent,
  dropSaveIntent,
  markDraftSent,
  markDraftToSave,
  readDraftToSave,
  readSentMark,
  SAVE_INTENT_MAX_AGE,
  encodeDraft,
  forgetSentPromise,
  readSetupDraft,
  SETUP_COOKIE,
  SETUP_COOKIE_MAX,
  SETUP_MAX_AGE,
  writeSetupDraft,
} from "./draft";

const NOW = Date.UTC(2026, 11, 29, 10);
const seconds = NOW / 1000;

const FULL: SetupAnswers = {
  city: "veliko-tarnovo",
  budgetFrom: 10000,
  budgetTo: 15000,
  guestsFrom: 80,
  guestsTo: 120,
  when: { kind: "dates", dates: ["2027-06-12", "2027-06-19"] },
  bride: "Ана-Мария",
  groom: "Георги",
};

const cookie = (data: object) => JSON.stringify({ v: 1, at: seconds, ...data });

beforeEach(() => {
  vi.clearAllMocks();
  headerValues.clear();
});

describe("четенето и записът на отговорите", () => {
  it.each<SetupWhen>([
    { kind: "unknown" },
    { kind: "date", date: "2027-06-12" },
    { kind: "dates", dates: ["2027-06-12", "2027-07-01"] },
    { kind: "period", from: "2027-05-01", to: "2027-06-30" },
    { kind: "month", month: "2027-06" },
    { kind: "seasons", seasons: ["summer", "autumn"], year: 2027 },
    { kind: "seasons", seasons: ["winter"], year: null },
  ])("обратно излиза същото: $kind", (when) => {
    const answers = { ...FULL, when };
    expect(decodeDraft(encodeDraft(answers, NOW), NOW)).toEqual(answers);
  });

  it("празните отговори не се пишат в нея", () => {
    expect(encodeDraft({ ...EMPTY_ANSWERS, city: "sofia" }, NOW)).toBe(cookie({ city: "sofia" }));
  });

  it.each([
    ["липсва", undefined],
    ["празна", ""],
    ["не е JSON", "{отговори"],
    ["число", "5"],
    ["списък", "[1]"],
    ["null", "null"],
    ["друга версия", JSON.stringify({ v: 2, at: seconds, city: "sofia" })],
    ["без време", JSON.stringify({ v: 1, city: "sofia" })],
    ["изтекла", JSON.stringify({ v: 1, at: seconds - SETUP_MAX_AGE - 1, city: "sofia" })],
    ["от бъдещето", JSON.stringify({ v: 1, at: seconds + 3 * 86400, city: "sofia" })],
    ["нищо в нея", cookie({})],
    ["чужд ключ", cookie({ city: "sofia", firm: 12 })],
    ["град с номер", cookie({ city: "12" })],
    ["град с адрес", cookie({ city: "sofia&x=1" })],
    ["гости като текст", cookie({ guestsTo: "120" })],
    ["гости дроб", cookie({ guestsTo: 1.5 })],
    ["гости нула", cookie({ guestsTo: 0 })],
    ["гости наобратно", cookie({ guestsFrom: 200, guestsTo: 100 })],
    ["бюджет отрицателен", cookie({ budgetTo: -1 })],
    ["бюджет наобратно", cookie({ budgetFrom: 2, budgetTo: 1 })],
    ["имейл вместо име", cookie({ bride: "ana@primer.bg" })],
    ["телефон вместо име", cookie({ groom: "0888 111 222" })],
    ["дълго име", cookie({ bride: "а".repeat(41) })],
    ["непознато кога", cookie({ when: { kind: "someday" } })],
    ["кога като текст", cookie({ when: "date" })],
    ["невалидна дата", cookie({ when: { kind: "date", date: "2027-02-30" } })],
    ["една дата в списъка", cookie({ when: { kind: "dates", dates: ["2027-06-12"] } })],
    ["шест дати", cookie({ when: { kind: "dates", dates: ["1", "2", "3", "4", "5", "6"].map((day) => `2027-06-0${day}`) } })],
    ["дати без ред", cookie({ when: { kind: "dates", dates: ["2027-06-19", "2027-06-12"] } })],
    ["период наобратно", cookie({ when: { kind: "period", from: "2027-06-30", to: "2027-05-01" } })],
    ["период от един ден", cookie({ when: { kind: "period", from: "2027-06-30", to: "2027-06-30" } })],
    ["месец тринайсет", cookie({ when: { kind: "month", month: "2027-13" } })],
    ["сезон без сезони", cookie({ when: { kind: "seasons", seasons: [], year: 2027 } })],
    ["два пъти лято", cookie({ when: { kind: "seasons", seasons: ["summer", "summer"], year: null } })],
    ["година с думи", cookie({ when: { kind: "seasons", seasons: ["summer"], year: "2027" } })],
    ["твърде дълга", cookie({ city: "sofia" }) + " ".repeat(SETUP_COOKIE_MAX)],
  ])("%s → без отговори, без грешка", async (_name, value) => {
    expect(decodeDraft(value, NOW)).toBeNull();
  });

  it("записаната преди 29 дни още важи", () => {
    expect(decodeDraft(JSON.stringify({ v: 1, at: seconds - 29 * 86400, city: "sofia" }), NOW)?.city).toBe("sofia");
  });

  it("чете от бисквитката sm_su", async () => {
    jar.get.mockReturnValue({ value: encodeDraft(FULL) });
    expect(await readSetupDraft()).toEqual(FULL);
    expect(jar.get).toHaveBeenCalledWith("sm_su");
    jar.get.mockReturnValue(undefined);
    expect(await readSetupDraft()).toBeNull();
  });

  it.each([
    ["https", true],
    ["http", false],
  ])("HttpOnly, Lax, за целия сайт, 30 дни; Secure при %s", async (protocol, secure) => {
    headerValues.set("x-forwarded-proto", protocol);
    expect(await writeSetupDraft(FULL)).toBe(true);
    const [name, value, options] = jar.set.mock.calls[0] ?? [];
    expect(name).toBe(SETUP_COOKIE);
    expect(decodeDraft(value as string)).toEqual(FULL);
    expect(options).toEqual({ httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: 30 * 24 * 60 * 60 });
  });

  it("най-дългите позволени отговори се побират", async () => {
    const long = "Щ".repeat(40);
    const dates = ["01", "02", "03", "04", "05"].map((day) => `2027-06-${day}`);
    const most = { ...FULL, city: "a".repeat(64), when: { kind: "dates", dates } as const, bride: long, groom: long };
    expect(await writeSetupDraft(most)).toBe(true);
    expect(encodeURIComponent(jar.set.mock.calls[0]?.[1] as string).length).toBeLessThanOrEqual(SETUP_COOKIE_MAX);
  });

  it("твърде дълги отговори не се пишат", async () => {
    expect(await writeSetupDraft({ ...FULL, bride: "я".repeat(2000) })).toBe(false);
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("изтриването и празните отговори махат бисквитката", async () => {
    await clearSetupDraft();
    await writeSetupDraft(EMPTY_ANSWERS);
    expect(jar.set.mock.calls).toEqual([
      [SETUP_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", secure: false, maxAge: 0 }],
      [SETUP_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", secure: false, maxAge: 0 }],
    ]);
  });
});

describe("„искам да ги запазя в профил“", () => {
  const stored = (data: object) => jar.get.mockReturnValue({ value: cookie({ city: "ruse", ...data }) });

  it("важи един час", async () => {
    stored({ save: seconds });
    expect(await readDraftToSave(NOW + SAVE_INTENT_MAX_AGE * 1000)).toMatchObject({ city: "ruse" });
    expect(await readDraftToSave(NOW + (SAVE_INTENT_MAX_AGE + 1) * 1000)).toBeNull();
  });

  it("без бележката няма намерение, а отговорите се четат", async () => {
    stored({});
    expect(await readDraftToSave(NOW)).toBeNull();
    expect(decodeDraft(cookie({ city: "ruse" }), NOW)).toMatchObject({ city: "ruse" });
  });

  it("повредена бележка прави бисквитката празна", () => {
    for (const save of ["1", 1.5, seconds + 10 * 24 * 60 * 60]) expect(decodeDraft(cookie({ city: "ruse", save }), NOW)).toBeNull();
  });

  it("натискането я слага, смененият отговор и отказът я махат", async () => {
    jar.get.mockReturnValue({ value: encodeDraft({ ...EMPTY_ANSWERS, city: "ruse" }) });
    await markDraftToSave();
    const marked = jar.set.mock.calls.at(-1)![1] as string;
    expect(JSON.parse(marked).save).toBeTypeOf("number");

    jar.get.mockReturnValue({ value: marked });
    // Преминаване от стъпка на стъпка записва същото: бележката остава.
    await writeSetupDraft({ ...EMPTY_ANSWERS, city: "ruse" });
    expect(JSON.parse(jar.set.mock.calls.at(-1)![1] as string).save).toBe(JSON.parse(marked).save);
    await writeSetupDraft({ ...EMPTY_ANSWERS, city: "varna" });
    expect(JSON.parse(jar.set.mock.calls.at(-1)![1] as string).save).toBeUndefined();
    await dropSaveIntent();
    expect(JSON.parse(jar.set.mock.calls.at(-1)![1] as string).save).toBeUndefined();
  });
});

describe("бележките при преминаване между стъпките", () => {
  const rewritten = () => JSON.parse(jar.set.mock.calls.at(-1)![1] as string) as { save?: number; sent?: boolean };
  const now = () => Math.floor(Date.now() / 1000);

  it("часът тече от натискането на „Запазете“, не от преминаването", async () => {
    const pressed = now() - 50 * 60;
    jar.get.mockReturnValue({ value: encodeDraft(FULL, Date.now(), pressed) });
    await writeSetupDraft({ ...FULL });
    expect(rewritten().save).toBe(pressed);
  });

  it("изтеклият час не се връща от преминаването", async () => {
    jar.get.mockReturnValue({ value: encodeDraft(FULL, Date.now(), now() - SAVE_INTENT_MAX_AGE - 5, true) });
    await writeSetupDraft({ ...FULL });
    expect(rewritten().save).toBeUndefined();
    expect(rewritten().sent).toBe(true);
  });
});

describe("бележката „пратени с регистрацията“", () => {
  const keepLast = () => {
    const value = jar.set.mock.calls.at(-1)![1] as string;
    jar.get.mockReturnValue({ value });
    return JSON.parse(value) as { sent?: unknown; save?: unknown };
  };

  it("остава при същите отговори и при отказ за запазване; при сменен става „предишните“", async () => {
    jar.get.mockReturnValue({ value: encodeDraft(FULL) });
    expect(await draftWasSent()).toBe(false);
    await markDraftSent();
    expect(keepLast()).toMatchObject({ sent: true });
    expect(await draftWasSent()).toBe(true);

    await writeSetupDraft({ ...FULL });
    expect(keepLast().sent).toBe(true);
    await markDraftToSave();
    expect(keepLast().sent).toBe(true);
    await dropSaveIntent();
    expect(keepLast()).toMatchObject({ sent: true });
    expect(keepLast().save).toBeUndefined();

    await writeSetupDraft({ ...FULL, guestsTo: 121 });
    expect(keepLast().sent).toBe("old");
    expect(await draftWasSent()).toBe(false);
    expect(await readSentMark()).toBe("old");
    // Остава и след още една промяна, преминаване и „Запазете“; ново изпращане я прави пак „пратени“.
    await writeSetupDraft({ ...FULL, guestsTo: 122 });
    expect(keepLast().sent).toBe("old");
    await writeSetupDraft({ ...FULL, guestsTo: 122 });
    expect(keepLast().sent).toBe("old");
    await markDraftToSave();
    expect(keepLast().sent).toBe("old");
    await dropSaveIntent();
    expect(keepLast().sent).toBe("old");
    await markDraftSent();
    expect(keepLast().sent).toBe(true);
  });

  it("непращани отговори не стават „предишни“ при смяна", async () => {
    jar.get.mockReturnValue({ value: encodeDraft(FULL) });
    await writeSetupDraft({ ...FULL, guestsTo: 121 });
    expect(keepLast().sent).toBeUndefined();
    expect(await readSentMark()).toBe(false);
  });

  it("друга стойност на бележката прави бисквитката празна", () => {
    for (const sent of [false, 1, "true", "new"]) expect(decodeDraft(cookie({ city: "ruse", sent }), NOW)).toBeNull();
  });
});

describe("„не се пазят“: устройството спира да обещава, но нищо не трие", () => {
  let stored: string | undefined;
  beforeEach(() => {
    jar.get.mockImplementation(() => (stored === undefined ? undefined : { value: stored }));
    jar.set.mockImplementation((_name: string, value: string) => {
      stored = value;
    });
  });
  const answers: SetupAnswers = { ...EMPTY_ANSWERS, city: "ruse", guestsTo: 80 };

  it.each([true, "old"] as const)("бележка %s става „past“; отговорите и желанието за запазване остават", async (sent) => {
    const now = Math.floor(Date.now() / 1000);
    stored = encodeDraft(answers, Date.now(), now, sent);
    await forgetSentPromise();
    expect(await readSetupDraft()).toEqual(answers);
    expect(await readSentMark()).toBe("past");
    expect(await draftWasSent()).toBe(false);
    expect(await readDraftToSave()).toEqual(answers);
    // Сменен отговор не връща обещанието; нова регистрация го дава наново.
    await writeSetupDraft({ ...answers, guestsTo: 90 });
    expect(await readSentMark()).toBe("past");
    await markDraftSent();
    expect(await readSentMark()).toBe(true);
  });

  it("неизпращани отговори и празно устройство не се пипат", async () => {
    stored = encodeDraft(answers);
    await forgetSentPromise();
    stored = undefined;
    await forgetSentPromise();
    expect(jar.set).not.toHaveBeenCalled();
  });
});

