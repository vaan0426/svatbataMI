import { describe, expect, it } from "vitest";

import { toFailure } from "@/lib/api/core";

import { describeError, errorMessage, fieldErrorText } from "./errors";
import { t } from "./index";

describe("грешките на сървъра → български текст", () => {
  it("няма връзка и спящ сървър", () => {
    expect(errorMessage({ ok: false, status: 0, code: "unreachable" })).toBe(t("errors.unreachable"));
    expect(errorMessage({ ok: false, status: 503 })).toBe("Сървърът се събужда. Опитайте пак след малко.");
  });

  it("по code — независимо от текста на сървъра", () => {
    expect(errorMessage({ ok: false, status: 403, code: "email_not_verified", detail: "English" })).toBe(
      t("errors.emailNotVerified"),
    );
    expect(errorMessage({ ok: false, status: 403, code: "active_wedding_exists" })).toBe(t("errors.activeWeddingExists"));
  });

  it("пробният профил: отказът demo_read_only (тялото, което дава сървърът) има свой текст", () => {
    const failure = toFailure(403, { detail: "The demo profile is read-only.", code: "demo_read_only" });
    expect(errorMessage(failure)).toBe(t("errors.demoReadOnly"));
    expect(errorMessage(failure, "profile")).toBe(t("errors.demoReadOnly"));
  });

  // Грешен вход: simplejwt връща само {"detail": …} без code (DRF AuthenticationFailed) —
  // текстът идва от състоянието 401 на мястото „вход“.
  it("грешен имейл или парола — с истинското тяло на сървъра", () => {
    const failure = toFailure(401, { detail: "No active account found with the given credentials" });
    expect(failure.code).toBeUndefined();
    expect(errorMessage(failure, "signIn")).toBe(t("errors.wrongCredentials"));
    expect(errorMessage(failure)).toBe(t("errors.signInNeeded"));
  });

  it("по status, когато няма code", () => {
    expect(errorMessage({ ok: false, status: 429 })).toBe(t("errors.throttled"));
    expect(errorMessage({ ok: false, status: 404 })).toBe(t("errors.notFound"));
    expect(errorMessage({ ok: false, status: 404 }, "demo")).toBe(t("errors.demoNotOffered"));
    expect(errorMessage({ ok: false, status: 500 })).toBe(t("errors.server"));
    expect(errorMessage({ ok: false, status: 418 })).toBe(t("errors.generic"));
  });

  it("грешки по полета — нашите текстове, не тези на сървъра", () => {
    const texts = describeError(
      { ok: false, status: 400, fieldErrors: { email: ["Въведете валиден имейл."], password: ["Твърде кратка."] } },
      "register",
    );
    expect(texts.message).toBe(t("errors.checkFields"));
    expect(texts.fields).toEqual({ email: t("errors.fields.email"), password: t("errors.fields.password") });
  });

  it.each([
    ["place_incomplete", "errors.placeIncomplete"],
    ["place_outside_country", "errors.placeOutsideCountry"],
    ["place_too_far", "errors.placeTooFar"],
  ] as const)("точката на фирмата: кодът на полето %s става наш текст", (code, key) => {
    const failure = toFailure(400, { latitude: [code] });
    expect(describeError(failure, "firmPage")).toEqual({ message: t("errors.checkFields"), fields: { latitude: t(key) } });
    expect(t(key)).not.toMatch(/[a-z_]/i);
  });

  it.each([
    ["firm_kind_not_offered", "errors.firmKindNotOffered"],
    ["firm_kind_business_only", "errors.firmKindBusinessOnly"],
  ] as const)("видът фирма при регистрацията: кодът %s става наш текст", (code, key) => {
    const failure = toFailure(400, { firm_kind: [code] });
    expect(describeError(failure, "register")).toEqual({ message: t("errors.checkFields"), fields: { firm_kind: t(key) } });
  });

  it("друг отказ за точката не показва думите на сървъра", () => {
    const failure = toFailure(400, { latitude: ["A valid number is required."] });
    expect(describeError(failure, "firmPage").fields.latitude).toBe(t("errors.byContext.firmPage.latitude"));
  });

  it("едно и също поле според мястото", () => {
    expect(fieldErrorText("token", "verifyEmail")).toBe(
      "Връзката от писмото вече не важи. Поискайте нова.",
    );
    expect(fieldErrorText("password", "verifyEmail")).toContain("Това не е паролата");
    expect(fieldErrorText("token", "passwordResetConfirm")).toContain("нова парола");
    expect(fieldErrorText("token")).toBe(t("errors.fields.token"));
  });

  it("непознато поле → общ текст; non_field_errors → общото изречение", () => {
    expect(fieldErrorText("mystery")).toBe(t("errors.fields.default"));
    const texts = describeError({ ok: false, status: 400, fieldErrors: { non_field_errors: ["Give both lat and lon"] } });
    expect(texts.fields).toEqual({});
    expect(texts.message).toBe(t("errors.generic"));
  });
});
