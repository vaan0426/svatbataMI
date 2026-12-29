import { describe, expect, it } from "vitest";

import { t } from "@/i18n";

import { normalizeWebsite, parseChosenForm, parseTypedForm } from "./firmForm";
import { loadedPrice } from "./money";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const EMPTY = { agreed: "", paid: "", due_date: "" };

describe("сумите", () => {
  it("празните полета не пипат вписаното", () => {
    expect(parseChosenForm(form(EMPTY))).toMatchObject({ ok: true, input: {} });
  });

  it("изтритото попълнено поле маха сумата и срока", () => {
    const parsed = parseChosenForm(form({ ...EMPTY, had_agreed: "1", had_paid: "1", had_due_date: "1" }));
    expect(parsed).toMatchObject({ ok: true });
    expect(parsed.ok && parsed.input).toEqual({ agreed: "0", paid: "0", due_date: null });
  });

  it("запетаята и интервалите се приемат; отрицателно и букви — не", () => {
    const parsed = parseChosenForm(form({ agreed: "8 000,50", paid: "0", due_date: "2027-03-01" }));
    expect(parsed.ok && parsed.input).toEqual({ agreed: "8000.50", paid: "0", due_date: "2027-03-01" });
    for (const bad of ["-5", "12лв", "1.234,5", "12345678901"]) {
      expect(parseChosenForm(form({ agreed: bad }))).toMatchObject({
        ok: false,
        state: { fieldErrors: { agreed: t("tasks.firm.errors.amount") } },
      });
    }
    expect(parseChosenForm(form({ due_date: "2027-02-30" }))).toMatchObject({ ok: false });
  });

  it("нула не се показва като цена", () => {
    for (const zero of ["0", "0.00", "", null, undefined]) expect(loadedPrice(zero)).toBeNull();
    expect(loadedPrice("0.50")).toBe("0.50");
  });
});

describe("вписаната фирма", () => {
  const firm = { name: "Чичо Петър", city: "", phone: "", website: "", note: "ред 1\r\nред 2" };

  it("градът е задължителен само без град на сватбата", () => {
    expect(parseTypedForm(form(firm))).toMatchObject({ ok: true, input: { city: "", note: "ред 1\nред 2" } });
    expect(parseTypedForm(form({ ...firm, needs_city: "1" }))).toMatchObject({
      ok: false,
      state: { fieldErrors: { city: t("tasks.firm.errors.city") } },
    });
  });

  const empty = { name: "Чичо Петър", city: "Враца", phone: "", website: "", note: "" };
  const had = { had_phone: "1", had_website: "1", had_note: "1", was_name: "Чичо Петър", was_city: "Враца" };
  const sent = (entries: Record<string, string>) => {
    const parsed = parseTypedForm(form(entries));
    return parsed.ok ? parsed.input : null;
  };

  // Сървърът помни фирмата по име и град и презаписва всеки изпратен контакт: непипнатото
  // празно поле на друга задача не бива да изтрие телефона, записан по-рано.
  it("празен телефон, сайт и бележка не се пращат", () => {
    expect(sent(empty)).toEqual({ name: "Чичо Петър", city: "Враца" });
    expect(sent({ ...empty, phone: "0888" })).toEqual({ name: "Чичо Петър", city: "Враца", phone: "0888" });
  });

  it("изтритото от попълненото се праща празно", () => {
    const cleared = { name: "Чичо Петър", city: "Враца", phone: "", website: "", note: "" };
    expect(sent({ ...empty, ...had })).toEqual(cleared);
    expect(sent({ ...empty, ...had, name: "чичо  ПЕТЪР", city: "враца" })).toMatchObject({ phone: "", note: "" });
  });

  it("при друго име или град изтритото поле не трие контактите на другата фирма", () => {
    expect(sent({ ...empty, ...had, name: "Бай Иван" })).toEqual({ name: "Бай Иван", city: "Враца" });
    expect(sent({ ...empty, ...had, city: "Монтана" })).toEqual({ name: "Чичо Петър", city: "Монтана" });
  });

  it("твърде дългите полета се отказват на сайта", () => {
    const long = { name: "а".repeat(161), city: "а".repeat(121), phone: "1".repeat(33), website: "", note: "а".repeat(501) };
    const parsed = parseTypedForm(form(long));
    expect(parsed.ok).toBe(false);
    expect(Object.keys((!parsed.ok && parsed.state.fieldErrors) || {}).sort()).toEqual(["city", "name", "note", "phone"]);
  });

  it("адресът на сайта получава https://; не-адрес и друг вид връзка се отказват", () => {
    expect(normalizeWebsite("")).toBe("");
    expect(normalizeWebsite("www.primer.bg")).toBe("https://www.primer.bg");
    expect(normalizeWebsite("http://primer.bg/a")).toBe("http://primer.bg/a");
    for (const bad of ["моята страница", "primer", "javascript://alert.bg", "ftp://primer.bg"]) {
      expect(normalizeWebsite(bad)).toBeNull();
    }
  });
});
