// @vitest-environment node
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";

import {
  authFailure,
  firstParam,
  looksLikeEmail,
  passwordChangedHref,
  readEmailForm,
  readRegisterForm,
  readResetForm,
  readSignInForm,
  readVerifyForm,
} from "./authForms";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const goodPersonal = {
  email: "  ana@primer.bg ",
  password: " tajna parola ",
  account_kind: "personal",
  accept_terms: "on",
};

describe("readRegisterForm", () => {
  it("за фирма пътува точният вид, без обща подсказка; при личен профил — нищо", () => {
    const business = readRegisterForm(form({ ...goodPersonal, account_kind: "business", firm_kind: "dj", role: "venue" }));
    expect(business.ok && business.input).toMatchObject({ account_kind: "business", firm_kind: "dj" });
    expect(business.ok && business.input.role).toBeUndefined();
    const personal = readRegisterForm(form({ ...goodPersonal, firm_kind: "dj" }));
    expect(personal.ok && personal.input.role).toBe("couple");
    expect(personal.ok && personal.input).not.toHaveProperty("firm_kind");
    const unknown = readRegisterForm(form({ ...goodPersonal, account_kind: "business", firm_kind: "spaceship" }));
    expect(unknown.ok).toBe(false);
  });

  it("личен профил: роля couple, език bg, паролата както е написана", () => {
    const read = readRegisterForm(form(goodPersonal));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.input).toEqual({
      email: "ana@primer.bg",
      password: " tajna parola ",
      account_kind: "personal",
      accept_terms: true,
      role: "couple",
      language: "bg",
    });
  });

  it("личен профил пренебрегва избора за фирма (иначе сървърът отказва)", () => {
    const read = readRegisterForm(form({ ...goodPersonal, role: "venue" }));
    expect(read.ok && read.input.role).toBe("couple");
  });

  it("фирма: ролята е задължителна и се изпраща", () => {
    const missing = readRegisterForm(form({ ...goodPersonal, account_kind: "business" }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.state.fieldErrors?.firm_kind).toBe(t("auth.register.roleRequired"));

    const read = readRegisterForm(form({ ...goodPersonal, account_kind: "business", role: "agency", first_name: " Ива " }));
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.input.role).toBe("agency");
      expect(read.input.first_name).toBe("Ива");
      expect(read.input).not.toHaveProperty("last_name");
    }
  });

  it("непозната роля (например admin) не минава", () => {
    const read = readRegisterForm(form({ ...goodPersonal, account_kind: "business", role: "admin" }));
    expect(read.ok).toBe(false);
  });

  it("празни полета и неотметнато съгласие → грешки до полетата, без паролата в стойностите", () => {
    const read = readRegisterForm(form({ password: "x", account_kind: "personal" }));
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.state.message).toBe(t("errors.checkFields"));
    expect(Object.keys(read.state.fieldErrors ?? {}).sort()).toEqual(["accept_terms", "email"]);
    expect(read.state.values).not.toHaveProperty("password");
    expect(JSON.stringify(read.state)).not.toContain('"x"');
  });

  it("без вид профил → грешка за вида", () => {
    const read = readRegisterForm(form({ email: "a@b.bg", password: "p", accept_terms: "on" }));
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.state.fieldErrors?.account_kind).toBe(t("errors.fields.account_kind"));
  });

  it("пази отметката за съгласието в стойностите (за да не се отмята след грешка)", () => {
    const read = readRegisterForm(form({ ...goodPersonal, email: "" }));
    expect(read.values.accept_terms).toBe("1");
  });
});

describe("readSignInForm", () => {
  it("празни полета → текстовете за входа", () => {
    const read = readSignInForm(form({}));
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.state.fieldErrors).toEqual({
      email: t("errors.byContext.signIn.email"),
      password: t("errors.byContext.signIn.password"),
    });
  });

  it("връща имейла без интервали, паролата както е", () => {
    const read = readSignInForm(form({ email: " a@b.bg ", password: " p " }));
    expect(read).toEqual({ ok: true, input: { email: "a@b.bg", password: " p " } });
  });
});

describe("readEmailForm", () => {
  it("взема имейла от формата, иначе резервния (бисквитката)", () => {
    expect(readEmailForm(form({ email: "x@y.bg" }), "z@y.bg")).toEqual({ ok: true, input: { email: "x@y.bg" } });
    expect(readEmailForm(form({}), "z@y.bg")).toEqual({ ok: true, input: { email: "z@y.bg" } });
    expect(readEmailForm(form({}), null).ok).toBe(false);
  });
});

describe("readVerifyForm и readResetForm", () => {
  it("без ключ → „връзката не важи“", () => {
    const verify = readVerifyForm(form({ password: "p" }));
    expect(verify.ok).toBe(false);
    if (!verify.ok) expect(verify.state.fieldErrors?.token).toBeTruthy();
    const reset = readResetForm(form({ password: "p", password_again: "p" }));
    expect(reset.ok).toBe(false);
    if (!reset.ok) expect(reset.state.fieldErrors?.token).toBeTruthy();
  });

  it("ключът с „:“ и „-“ минава непроменен", () => {
    const token = "MQ:1u2X-ab:Zx-9_q";
    expect(readVerifyForm(form({ token, password: "p" }))).toEqual({ ok: true, input: { token, password: "p" } });
  });

  it("двете нови пароли трябва да са еднакви", () => {
    const read = readResetForm(form({ token: "k", password: "edno1234", password_again: "drugo123" }));
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.state.fieldErrors).toEqual({ password_again: t("auth.passwordsDiffer") });
    expect(readResetForm(form({ token: "k", password: "edno1234", password_again: "edno1234" }))).toEqual({
      ok: true,
      input: { token: "k", password: "edno1234" },
    });
  });
});

describe("authFailure", () => {
  it("429 на часовите места → „до един час“; иначе общият текст", () => {
    const failure = { ok: false as const, status: 429 };
    expect(authFailure(failure, "register", undefined, { hourly: true }).message).toBe(t("auth.throttledHour"));
    expect(authFailure(failure, "signIn").message).toBe(t("errors.throttled"));
  });

  it("не показва текста на сървъра", () => {
    const state = authFailure(
      { ok: false, status: 400, fieldErrors: { password: ["This password is too common."] }, detail: "English" },
      "register",
    );
    expect(JSON.stringify(state)).not.toMatch(/common|English/);
    expect(state.fieldErrors?.password).toBe(t("errors.fields.password"));
  });
});

describe("дребните помощници", () => {
  it("looksLikeEmail", () => {
    expect(looksLikeEmail("a@b.bg")).toBe(true);
    expect(looksLikeEmail("a b@c")).toBe(false);
    expect(looksLikeEmail(undefined)).toBe(false);
    expect(looksLikeEmail(`${"a".repeat(260)}@b.bg`)).toBe(false);
  });

  it("passwordChangedHref и firstParam", () => {
    expect(passwordChangedHref()).toBe("/vhod?notice=password");
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam(" ")).toBeNull();
    expect(firstParam(undefined)).toBeNull();
  });
});
