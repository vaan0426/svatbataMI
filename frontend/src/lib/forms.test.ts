import { describe, expect, it } from "vitest";

import { t } from "@/i18n";

import { failureState, formChecked, formRaw, formText } from "./forms";

describe("формите", () => {
  it("чете полетата", () => {
    const data = new FormData();
    data.set("email", "  a@b.bg ");
    data.set("password", " секрет ");
    data.set("accept_terms", "on");
    expect(formText(data, "email")).toBe("a@b.bg");
    expect(formRaw(data, "password")).toBe(" секрет ");
    expect(formChecked(data, "accept_terms")).toBe(true);
    expect(formChecked(data, "missing")).toBe(false);
    expect(formText(data, "missing")).toBe("");
  });

  it("отказ → FormState", () => {
    const state = failureState({ ok: false, status: 400, fieldErrors: { email: ["x"] } }, "register", { email: "a" });
    expect(state).toEqual({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { email: t("errors.fields.email") },
      values: { email: "a" },
    });
  });
});
