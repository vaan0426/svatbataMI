import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import type { VenueDish, VenueMenu } from "@/lib/api/venues";

import { dishFormValues, menuFormValues, parseDishForm, parseMenuForm } from "./menuFields";

function form(entries: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) {
    for (const one of Array.isArray(value) ? value : [value]) data.append(key, one);
  }
  return data;
}

const MENU = { name: " Сватбено ", variant: "child", price_per_person: "1 045,5", description: "", is_active: "on" };
const DISH = { course: "starter", name: "Салата", description: "", order: "" };

describe("формата за меню", () => {
  it("цената остава низ (без float), запетаята става точка", () => {
    const parsed = parseMenuForm(form(MENU));
    expect(parsed).toMatchObject({
      ok: true,
      input: { name: "Сватбено", variant: "child", price_per_person: "1045.5", is_active: true },
    });
  });

  it("без отметка менюто е спряно", () => {
    const rest: Record<string, string> = { ...MENU };
    delete rest.is_active;
    expect(parseMenuForm(form(rest))).toMatchObject({ ok: true, input: { is_active: false } });
  });

  it.each([
    ["", "res.fields.priceRequired"],
    ["-1", "res.fields.priceInvalid"],
    ["45,505", "res.fields.priceInvalid"],
    ["евтино", "res.fields.priceInvalid"],
    ["12345678901", "res.fields.priceInvalid"],
  ] as const)("цена „%s“ се отказва", (price, key) => {
    const parsed = parseMenuForm(form({ ...MENU, price_per_person: price }));
    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.state.fieldErrors).toEqual({ price_per_person: t(key) });
  });

  it("без име, с твърде дълго име и с непознат вид — грешка при полето", () => {
    for (const [field, value, key] of [
      ["name", "", "res.fields.nameRequired"],
      ["name", "а".repeat(161), "res.fields.nameTooLong"],
      ["variant", "gluten-free", "res.fields.kindInvalid"],
    ] as const) {
      const parsed = parseMenuForm(form({ ...MENU, [field]: value }));
      expect(!parsed.ok && parsed.state.fieldErrors).toEqual({ [field]: t(key) });
    }
  });
});

describe("формата за ястие", () => {
  it("отметнатите алергени се пращат като списък; без отметки — празен списък", () => {
    expect(parseDishForm(form({ ...DISH, allergens: ["milk", "eggs", "milk"] }))).toMatchObject({
      ok: true,
      input: { course: "starter", name: "Салата", order: 0, allergens: ["milk", "eggs"] },
      values: { allergens: "milk,eggs" },
    });
    expect(parseDishForm(form(DISH))).toMatchObject({ ok: true, input: { allergens: [] } });
  });

  it.each([
    ["name", "", "res.fields.nameRequired"],
    ["course", "soup", "res.fields.courseInvalid"],
    ["description", "а".repeat(256), "res.fields.descriptionTooLong"],
    ["order", "-1", "res.fields.orderInvalid"],
    ["order", "1,5", "res.fields.orderInvalid"],
    ["order", "32768", "res.fields.orderInvalid"],
  ] as const)("поле %s със стойност „%s“ се отказва, а отметките се помнят", (field, value, key) => {
    const parsed = parseDishForm(form({ ...DISH, [field]: value, allergens: ["fish"] }));
    expect(!parsed.ok && parsed.state.fieldErrors).toEqual({ [field]: t(key) });
    expect(parsed.values.allergens).toBe("fish");
  });
});

describe("стойностите за полетата", () => {
  it("менюто и ястието се връщат както са записани", () => {
    const menu = { name: "М", variant: "vegan", price_per_person: "45.00", description: "Д", is_active: false } as VenueMenu;
    expect(menuFormValues(menu)).toEqual({ name: "М", variant: "vegan", price_per_person: "45", description: "Д", is_active: "" });
    const dish = { course: "dessert", name: "Торта", description: "", order: 0, allergens: ["eggs", "milk"] } as VenueDish;
    expect(dishFormValues(dish)).toEqual({ course: "dessert", name: "Торта", description: "", order: "", allergens: "eggs,milk" });
  });
});
