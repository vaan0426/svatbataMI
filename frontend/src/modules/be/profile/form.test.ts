import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import type { MeUser } from "@/lib/api/types";

import { languageOptions, parseProfileForm, profileFormValues } from "./form";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe("parseProfileForm", () => {
  it("само полетата, които сървърът приема; имейлът не се праща", () => {
    const result = parseProfileForm(
      form({ first_name: " Елена ", last_name: "Иванова", phone: "0888 123 456", language: "bg", email: "x@y.bg" }),
    );
    expect(result).toEqual({
      ok: true,
      input: { first_name: "Елена", last_name: "Иванова", phone: "0888 123 456", language: "bg" },
      values: { first_name: "Елена", last_name: "Иванова", phone: "0888 123 456", language: "bg" },
    });
  });

  it("празно е позволено (изтрива стойността)", () => {
    const result = parseProfileForm(form({ phone: "" }));
    expect(result.ok && result.input).toEqual({ phone: "" });
  });

  it("твърде дълго → грешка по полето, на български", () => {
    const result = parseProfileForm(form({ phone: "1".repeat(33), first_name: "Е" }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.state.fieldErrors).toEqual({ phone: t("profile.form.tooLong", { max: 32 }) });
    expect(result.state.values).toEqual({ first_name: "Е", phone: "1".repeat(33) });
  });
});

describe("profileFormValues и languageOptions", () => {
  it("празните полета от сървъра дават празни стойности във формата", () => {
    const user: MeUser = {
      id: 1,
      email: "a@b.bg",
      names: { first_name: "Елена", last_name: "" },
      is_staff: false,
      email_verified: true,
      account_kind: "personal",
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "",
      is_demo: false,
    };
    expect(profileFormValues(user)).toEqual({ first_name: "Елена", last_name: "", phone: "", language: "" });
  });

  it("непознатият досегашен език не се губи", () => {
    expect(languageOptions("").map((option) => option.value)).toEqual(["bg", "en"]);
    expect(languageOptions("de").map((option) => option.value)).toEqual(["bg", "en", "de"]);
  });
});
