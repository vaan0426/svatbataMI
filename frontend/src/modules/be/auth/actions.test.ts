// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import { initialFormState } from "@/lib/forms";

// Пренасочването в Next хвърля — тук хвърляме знак с адреса.
const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect: redirectMock }));

const api = vi.hoisted(() => ({
  register: vi.fn(),
  resendVerification: vi.fn(),
  requestPasswordReset: vi.fn(),
  verifyEmail: vi.fn(),
  confirmPasswordReset: vi.fn(),
  getCities: vi.fn(),
  lettersAreSent: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

const session = vi.hoisted(() => ({
  signIn: vi.fn(),
  signInDemo: vi.fn(),
  getSession: vi.fn(),
  clearSessionCookies: vi.fn(),
}));
vi.mock("@/lib/session", async () => ({
  ...session,
  safeNext: (await import("@/lib/session/safeNext")).safeNext,
  firstPageFor: (await import("@/lib/session/firstPage")).firstPageFor,
}));

const pending = vi.hoisted(() => ({ rememberPendingEmail: vi.fn(), readPendingEmail: vi.fn() }));
vi.mock("./pendingEmail", () => pending);

const draft = vi.hoisted(() => ({
  clearSetupDraft: vi.fn(),
  draftWasSent: vi.fn(),
  dropSaveIntent: vi.fn(),
  forgetSentPromise: vi.fn(),
  markDraftSent: vi.fn(),
  readSetupDraft: vi.fn(),
}));
vi.mock("../../mg/setup/draft", () => draft);
const keep = vi.hoisted(() => ({ weddingAfterSignIn: vi.fn() }));
vi.mock("../../mg/setup/keep", () => keep);

import {
  demoSignInAction,
  forgotPasswordAction,
  registerAction,
  resendForSessionAction,
  resendVerificationAction,
  resetPasswordAction,
  signInAction,
  verifyEmailAction,
} from "./actions";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("registerAction", () => {
  const good = { email: "Ana@Primer.bg", password: "parola-dulga-1", account_kind: "personal", accept_terms: "on" };

  it("успех → имейлът в бисквитката и „Проверете пощата“ (без имейла в адреса)", async () => {
    api.register.mockResolvedValue({ ok: true, data: { detail: "x", email: "ana@primer.bg" } });
    await expect(registerAction(initialFormState, form(good))).rejects.toThrow("REDIRECT:/proveri-poshtata");
    expect(pending.rememberPendingEmail).toHaveBeenCalledWith("ana@primer.bg");
    expect(api.register).toHaveBeenCalledWith(expect.objectContaining({ account_kind: "personal", role: "couple", accept_terms: true }));
  });

  it("локална грешка → сървърът не се пита", async () => {
    const state = await registerAction(initialFormState, form({ ...good, accept_terms: "" }));
    expect(state.fieldErrors?.accept_terms).toBeTruthy();
    expect(api.register).not.toHaveBeenCalled();
  });

  it("429 → спокоен текст „до един час“; паролата не се връща", async () => {
    api.register.mockResolvedValue({ ok: false, status: 429, detail: "Request was throttled." });
    const state = await registerAction(initialFormState, form(good));
    expect(state.message).toBe(t("auth.throttledHour"));
    expect(JSON.stringify(state)).not.toContain("parola-dulga-1");
    expect(pending.rememberPendingEmail).not.toHaveBeenCalled();
  });

  it("грешка за паролата от сървъра → български текст до полето", async () => {
    api.register.mockResolvedValue({ ok: false, status: 400, fieldErrors: { password: ["Too common"] } });
    const state = await registerAction(initialFormState, form(good));
    expect(state.fieldErrors?.password).toBe(t("errors.fields.password"));
  });
});

describe("signInAction", () => {
  it("грешни данни → едно неутрално изречение, без грешки по полета", async () => {
    // Истинското тяло на сървъра при грешен вход: само detail, без code.
    session.signIn.mockResolvedValue(toFailure(401, { detail: "No active account found with the given credentials" }));
    const state = await signInAction(initialFormState, form({ email: "a@b.bg", password: "p" }));
    expect(state.message).toBe(t("errors.wrongCredentials"));
    expect(state.fieldErrors).toEqual({});
    expect(state.values).toEqual({ email: "a@b.bg" });
  });

  it("безопасен next → там", async () => {
    session.signIn.mockResolvedValue({ ok: true, data: { kind: "personal" } });
    await expect(signInAction(initialFormState, form({ email: "a@b.bg", password: "p", next: "/profil" }))).rejects.toThrow(
      "REDIRECT:/profil",
    );
  });

  it("опасен next → първата страница за вида профил", async () => {
    session.signIn.mockResolvedValue({ ok: true, data: { kind: "business" } });
    for (const next of ["//evil.example", "https://evil.example", "/\\evil"]) {
      await expect(signInAction(initialFormState, form({ email: "a@b.bg", password: "p", next }))).rejects.toThrow(
        "REDIRECT:/moyata-firma",
      );
    }
  });

  it("профилът не дойде → към „Моята сватба“", async () => {
    session.signIn.mockResolvedValue({ ok: true, data: null });
    await expect(signInAction(initialFormState, form({ email: "a@b.bg", password: "p" }))).rejects.toThrow(
      "REDIRECT:/moyata-svatba",
    );
  });
});

describe("demoSignInAction", () => {
  it("не се предлага → спокоен текст", async () => {
    session.signInDemo.mockResolvedValue({ ok: false, status: 404 });
    const state = await demoSignInAction(initialFormState, form({}));
    expect(state.message).toBe(t("errors.demoNotOffered"));
  });

  it("успех → първата страница", async () => {
    session.signInDemo.mockResolvedValue({ ok: true, data: { kind: "personal" } });
    await expect(demoSignInAction(initialFormState, form({}))).rejects.toThrow("REDIRECT:/moyata-svatba");
    expect(session.signInDemo).toHaveBeenCalledWith("couple");
  });

  it("пробен ресторант → „Моята фирма“, и когато „next“ сочи другаде", async () => {
    session.signInDemo.mockResolvedValue({ ok: true, data: { kind: "business" } });
    const data = form({ profile: "venue", next: "/moyata-svatba" });
    await expect(demoSignInAction(initialFormState, data)).rejects.toThrow("REDIRECT:/moyata-firma");
    expect(session.signInDemo).toHaveBeenCalledWith("venue");
  });

  it.each(["couple", "venue"])("%s: желанието да се запазят отговорите пада, самите отговори остават", async (profile) => {
    session.signInDemo.mockResolvedValueOnce({ ok: false, status: 404 });
    await demoSignInAction(initialFormState, form({ profile }));
    expect(draft.dropSaveIntent).not.toHaveBeenCalled();
    session.signInDemo.mockResolvedValue({ ok: true, data: { kind: profile === "venue" ? "business" : "personal" } });
    await expect(demoSignInAction(initialFormState, form({ profile }))).rejects.toThrow("REDIRECT:");
    expect(draft.dropSaveIntent).toHaveBeenCalledTimes(1);
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
  });

  it("непозната стойност за профила → на двойка", async () => {
    session.signInDemo.mockResolvedValue({ ok: false, status: 404 });
    await demoSignInAction(initialFormState, form({ profile: "admin" }));
    expect(session.signInDemo).toHaveBeenCalledWith("couple");
  });
});

describe("повторно писмо и забравена парола", () => {
  it("без поле за имейл → взема имейла от бисквитката; отговорът е винаги същият", async () => {
    pending.readPendingEmail.mockResolvedValue("ana@primer.bg");
    api.resendVerification.mockResolvedValue({ ok: true, data: { detail: "x" } });
    const state = await resendVerificationAction(initialFormState, form({}));
    expect(api.resendVerification).toHaveBeenCalledWith("ana@primer.bg");
    expect(state).toEqual({ ok: true, message: t("auth.checkEmail.resendDone") });
  });

  it("бисквитката с имейла е изтекла и поле няма → молба за имейла (формата показва полето)", async () => {
    pending.readPendingEmail.mockResolvedValue(null);
    const state = await resendVerificationAction(initialFormState, form({}));
    expect(api.resendVerification).not.toHaveBeenCalled();
    expect(state.message).toBe(t("auth.checkEmail.askEmail"));
    expect(state.fieldErrors?.email).toBeTruthy();
  });

  it("от лентата → имейлът на влезлия човек", async () => {
    session.getSession.mockResolvedValue({ user: { email: "me@primer.bg" } });
    api.resendVerification.mockResolvedValue({ ok: true, data: { detail: "x" } });
    const state = await resendForSessionAction();
    expect(api.resendVerification).toHaveBeenCalledWith("me@primer.bg");
    expect(state.ok).toBe(true);
  });

  it("от лентата без вход → не праща нищо", async () => {
    session.getSession.mockResolvedValue(null);
    const state = await resendForSessionAction();
    expect(state.ok).toBe(false);
    expect(api.resendVerification).not.toHaveBeenCalled();
  });

  it("забравена парола → винаги същото потвърждение", async () => {
    api.requestPasswordReset.mockResolvedValue({ ok: true, data: { detail: "x" } });
    const state = await forgotPasswordAction(initialFormState, form({ email: "nqma@primer.bg" }));
    expect(state.ok).toBe(true);
    expect(state.message).toBe(t("auth.forgot.done"));
  });

  it("сървърът спи → спокоен текст", async () => {
    api.requestPasswordReset.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const state = await forgotPasswordAction(initialFormState, form({ email: "a@b.bg" }));
    expect(state.message).toBe(t("errors.unreachable"));
  });
});

describe("verifyEmailAction", () => {
  it("успех", async () => {
    api.verifyEmail.mockResolvedValue({ ok: true, data: { detail: "x" } });
    const state = await verifyEmailAction(initialFormState, form({ token: "a:b-c", password: "p" }));
    expect(api.verifyEmail).toHaveBeenCalledWith({ token: "a:b-c", password: "p" });
    expect(state.ok).toBe(true);
  });

  it("стара връзка → „връзката не важи“", async () => {
    api.verifyEmail.mockResolvedValue({ ok: false, status: 400, fieldErrors: { token: ["not valid"] } });
    const state = await verifyEmailAction(initialFormState, form({ token: "a:b", password: "p" }));
    expect(state.fieldErrors?.token).toBeTruthy();
    expect(state.message).toBe(t("auth.verify.linkDead"));
  });

  it("грешна парола → казва го до полето", async () => {
    api.verifyEmail.mockResolvedValue({ ok: false, status: 400, fieldErrors: { password: ["wrong"] } });
    const state = await verifyEmailAction(initialFormState, form({ token: "a:b", password: "p" }));
    expect(state.fieldErrors?.password).toBe(t("errors.byContext.verifyEmail.password"));
  });
});

describe("resetPasswordAction", () => {
  it("успех → маха бисквитките и води към входа с бележка", async () => {
    api.confirmPasswordReset.mockResolvedValue({ ok: true, data: { detail: "x" } });
    await expect(
      resetPasswordAction(initialFormState, form({ token: "k:1", password: "nova-parola-1", password_again: "nova-parola-1" })),
    ).rejects.toThrow("REDIRECT:/vhod?notice=password");
    expect(session.clearSessionCookies).toHaveBeenCalled();
  });

  it("чакащите отговори са изхвърлени → остава тук и го казва; бисквитките за входа пак се махат", async () => {
    api.confirmPasswordReset.mockResolvedValue({ ok: true, data: { detail: "x", wedding: "expired" } });
    const state = await resetPasswordAction(
      initialFormState,
      form({ token: "k:1", password: "nova-parola-1", password_again: "nova-parola-1" }),
    );
    expect(state).toEqual({ ok: true, message: t("auth.signIn.passwordChanged"), values: { wedding: "expired" } });
    expect(session.clearSessionCookies).toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
    // Копието на устройството и желанието за запазване остават: входът ще предложи точно тях.
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    expect(draft.dropSaveIntent).not.toHaveBeenCalled();
  });

  it("стара връзка → „поискайте нова“", async () => {
    api.confirmPasswordReset.mockResolvedValue({ ok: false, status: 400, fieldErrors: { token: ["x"] } });
    const state = await resetPasswordAction(initialFormState, form({ token: "k", password: "a1b2c3d4e5", password_again: "a1b2c3d4e5" }));
    expect(state.message).toBe(t("auth.reset.linkDead"));
    expect(session.clearSessionCookies).not.toHaveBeenCalled();
  });
});

describe("отговорите за сватбата при регистрация и вход", () => {
  const ticked = {
    email: "ana@primer.bg",
    password: "parola-dulga-1",
    account_kind: "personal",
    accept_terms: "on",
    answers_offered: "1",
    keep_answers: "on",
  };
  const answers = {
    city: "ruse",
    budgetFrom: null,
    budgetTo: null,
    guestsFrom: null,
    guestsTo: 90,
    when: { kind: "unknown" },
    bride: "Ана",
    groom: "Иво",
  };

  beforeEach(() => {
    draft.readSetupDraft.mockResolvedValue(answers);
    api.getCities.mockResolvedValue({ ok: true, data: [{ slug: "ruse" }] });
    api.lettersAreSent.mockResolvedValue(true);
    api.register.mockResolvedValue({ ok: true, data: { email: "ana@primer.bg" } });
  });

  it("с отметка тръгват с регистрацията и намерението остава", async () => {
    await expect(registerAction(initialFormState, form(ticked))).rejects.toThrow("REDIRECT:/proveri-poshtata");
    expect(api.register.mock.calls[0]![0].wedding).toEqual({ title: "Ана и Иво", city: "ruse", expected_guests: 90 });
    expect(draft.markDraftSent).toHaveBeenCalled();
  });

  it("без отметка и за фирма не тръгват", async () => {
    await expect(registerAction(initialFormState, form({ ...ticked, keep_answers: "" }))).rejects.toThrow("REDIRECT:");
    await expect(
      registerAction(initialFormState, form({ ...ticked, account_kind: "business", role: "venue" })),
    ).rejects.toThrow("REDIRECT:");
    for (const [input] of api.register.mock.calls) expect(input.wedding).toBeUndefined();
    expect(draft.dropSaveIntent).toHaveBeenCalledTimes(2);
  });

  it("без писма имената и градът не тръгват: отметката пада и се казва защо", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    const state = await registerAction(initialFormState, form(ticked));
    expect(state.message).toBe(t("answers.register.lettersOff"));
    expect(state.values?.keep_answers).toBe("");
    expect(JSON.stringify(state)).not.toMatch(/Ана|ruse/);
    expect(api.register).not.toHaveBeenCalled();
    expect(draft.markDraftSent).not.toHaveBeenCalled();
    // Без отметка регистрацията върви както обикновено и за писмата не се пита.
    api.lettersAreSent.mockClear();
    await expect(registerAction(initialFormState, form({ ...ticked, keep_answers: "" }))).rejects.toThrow("REDIRECT:");
    expect(api.lettersAreSent).not.toHaveBeenCalled();
  });

  it("вече ги няма: не се регистрира мълчаливо без тях", async () => {
    draft.readSetupDraft.mockResolvedValue(null);
    const state = await registerAction(initialFormState, form(ticked));
    expect(state.message).toBe(t("answers.register.gone"));
    expect(state.values?.keep_answers).toBe("");
    expect(api.register).not.toHaveBeenCalled();
  });

  it("вече няма какво да се запази: не се регистрира, отметката пада и се иска допълване", async () => {
    draft.readSetupDraft.mockResolvedValue({ ...answers, city: null, guestsFrom: 80, guestsTo: null, groom: null });
    const state = await registerAction(initialFormState, form(ticked));
    expect(state.message).toBe(t("answers.register.incomplete"));
    expect(state.values?.keep_answers).toBe("");
    expect(JSON.stringify(state)).not.toContain("Ана");
    expect(api.register).not.toHaveBeenCalled();
    expect(draft.markDraftSent).not.toHaveBeenCalled();
  });

  it("за фирма с отметка от друг раздел: точният вид тръгва, отговорите — не", async () => {
    await expect(
      registerAction(initialFormState, form({ ...ticked, account_kind: "business", firm_kind: "dj" })),
    ).rejects.toThrow("REDIRECT:/proveri-poshtata");
    expect(api.register.mock.calls[0]![0]).toMatchObject({ account_kind: "business", firm_kind: "dj" });
    expect(api.register.mock.calls[0]![0]).not.toHaveProperty("wedding");
    expect(draft.markDraftSent).not.toHaveBeenCalled();
  });

  it("отказани от сървъра: казва се, отметката пада, а отговорите не влизат в състоянието", async () => {
    api.register.mockResolvedValue({ ok: false, status: 400, fieldErrors: { wedding: ["wedding_answers_refused"] } });
    const state = await registerAction(initialFormState, form(ticked));
    expect(state.message).toBe(t("answers.register.refused"));
    expect(state.fieldErrors).toBeUndefined();
    expect(state.values?.keep_answers).toBe("");
    expect(JSON.stringify(state)).not.toContain("Иво");
  });

  it("вход с отметка: адресът от отговорите печели пред next", async () => {
    session.signIn.mockResolvedValue({ ok: true, data: { kind: "personal", user: {} } });
    keep.weddingAfterSignIn.mockResolvedValue("/moyata-svatba?gotovo=zapazeni");
    await expect(
      signInAction(initialFormState, form({ email: "a@b.bg", password: "p", next: "/profil", answers_offered: "1", keep_answers: "on" })),
    ).rejects.toThrow("REDIRECT:/moyata-svatba?gotovo=zapazeni");
    expect(keep.weddingAfterSignIn).toHaveBeenCalledWith(expect.anything(), true);
  });

  it("вход без отметка, но с отговори на устройството: решава weddingAfterSignIn", async () => {
    session.signIn.mockResolvedValue({ ok: true, data: { kind: "personal", user: {} } });
    await expect(signInAction(initialFormState, form({ email: "a@b.bg", password: "p" }))).rejects.toThrow("REDIRECT:");
    expect(keep.weddingAfterSignIn).toHaveBeenCalledWith(expect.anything(), false);
  });

  it.each(["saved", "kept", "expired"])("потвърждаване (%s): копието на устройството не се трие — може да е от друга регистрация", async (wedding) => {
    api.verifyEmail.mockResolvedValue({ ok: true, data: { wedding } });
    draft.draftWasSent.mockResolvedValue(true);
    const state = await verifyEmailAction(initialFormState, form({ token: "a:b", password: "parola-dulga-1" }));
    expect(state).toMatchObject({ ok: true, values: { wedding } });
    expect(draft.clearSetupDraft).not.toHaveBeenCalled();
    // Сватбата вече е направена: входът да не предложи втора от същите отговори.
    expect(draft.dropSaveIntent).toHaveBeenCalledTimes(wedding === "saved" ? 1 : 0);
  });

  it("вход без показана отметка и без отговори не пита нищо; пробният вход — никога", async () => {
    draft.readSetupDraft.mockResolvedValue(null);
    session.signIn.mockResolvedValue({ ok: true, data: { kind: "personal", user: {} } });
    await expect(signInAction(initialFormState, form({ email: "a@b.bg", password: "p" }))).rejects.toThrow("REDIRECT:");
    session.signInDemo.mockResolvedValue({ ok: true, data: { kind: "personal" } });
    await expect(demoSignInAction(initialFormState, form({ keep_answers: "on" }))).rejects.toThrow("REDIRECT:");
    expect(keep.weddingAfterSignIn).not.toHaveBeenCalled();
  });
});

describe("„не се пазят“ спира обещанието на устройството", () => {
  it.each([
    ["нова парола", () => resetPasswordAction, api.confirmPasswordReset, { token: "k", password: "parola-dulga-1", password_again: "parola-dulga-1" }],
    ["потвърждаване", () => verifyEmailAction, api.verifyEmail, { token: "k", password: "parola-dulga-1" }],
  ] as const)("%s: само при „expired“", async (_name, action, call, fields) => {
    call.mockResolvedValue({ ok: true, data: { detail: "x", wedding: "expired" } });
    await action()(initialFormState, form(fields));
    expect(draft.forgetSentPromise).toHaveBeenCalledTimes(1);
    draft.forgetSentPromise.mockClear();
    call.mockResolvedValue({ ok: true, data: { detail: "x", wedding: "kept" } });
    await action()(initialFormState, form(fields)).catch(() => undefined);
    expect(draft.forgetSentPromise).not.toHaveBeenCalled();
  });
});
