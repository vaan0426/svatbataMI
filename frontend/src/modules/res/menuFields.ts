import { t } from "@/i18n";
import type { DishCourse, MenuKind, VenueDish, VenueDishInput, VenueMenu, VenueMenuInput } from "@/lib/api/venues";
import { formChecked, formText } from "@/lib/forms";

import { NAME_MAX, outcome, parseMoney, parseWhole, requiredText, type Parsed } from "./form";

// Формите на менюто и на ястието: четат полетата, проверяват ги със същите граници като
// сървъра (apps/venues) и ги превръщат в тялото на заявката. Цената остава низ — без float.

export const DISH_DESCRIPTION_MAX = 255;
/** Най-големият „ред в менюто“ (границата на базата). */
export const ORDER_MAX = 32_767;
export const MENU_KINDS: readonly MenuKind[] = ["standard", "child", "vegetarian", "vegan", "fasting", "other"];
/** Частите на менюто в реда, в който се показват. */
export const COURSES: readonly DishCourse[] = ["starter", "main", "dessert", "drinks", "other"];

export type MenuFormField = "name" | "variant" | "price_per_person" | "description" | "is_active";
/** allergens: кодовете, разделени със запетая. */
export type DishFormField = "course" | "name" | "description" | "order" | "allergens";

export function parseMenuForm(formData: FormData): Parsed<VenueMenuInput> {
  const values: Record<MenuFormField, string> = {
    name: formText(formData, "name"),
    variant: formText(formData, "variant"),
    price_per_person: formText(formData, "price_per_person"),
    description: formText(formData, "description"),
    is_active: formChecked(formData, "is_active") ? "1" : "",
  };
  const errors: Record<string, string> = {};

  const nameError = requiredText(values.name, NAME_MAX, t("res.fields.nameRequired"), t("res.fields.nameTooLong"));
  if (nameError) errors.name = nameError;

  const variant = MENU_KINDS.find((item) => item === values.variant);
  if (!variant) errors.variant = t("res.fields.kindInvalid");

  const price = parseMoney(values.price_per_person);
  if (price === "") errors.price_per_person = t("res.fields.priceRequired");
  else if (price === null) errors.price_per_person = t("res.fields.priceInvalid");

  return outcome(
    {
      name: values.name,
      description: values.description,
      price_per_person: price ?? "",
      is_active: values.is_active === "1",
      variant: variant ?? "standard",
    },
    errors,
    values,
  );
}

/** Отметнатите кодове. Кои са позволени и в какъв ред, решава сървърът. */
function checkedCodes(formData: FormData): string[] {
  return [...new Set(formData.getAll("allergens").filter((code): code is string => typeof code === "string"))];
}

export function parseDishForm(formData: FormData): Parsed<VenueDishInput> {
  const allergens = checkedCodes(formData);
  const values: Record<DishFormField, string> = {
    course: formText(formData, "course"),
    name: formText(formData, "name"),
    description: formText(formData, "description"),
    order: formText(formData, "order"),
    allergens: allergens.join(","),
  };
  const errors: Record<string, string> = {};

  const course = COURSES.find((item) => item === values.course);
  if (!course) errors.course = t("res.fields.courseInvalid");

  const nameError = requiredText(values.name, NAME_MAX, t("res.fields.nameRequired"), t("res.fields.nameTooLong"));
  if (nameError) errors.name = nameError;

  if (values.description.length > DISH_DESCRIPTION_MAX) errors.description = t("res.fields.descriptionTooLong");

  // Празно поле е нула: така го пише и сървърът, когато не е пратено.
  const order = values.order === "" ? 0 : parseWhole(values.order, 0, ORDER_MAX);
  if (order === null) errors.order = t("res.fields.orderInvalid");

  return outcome(
    { course: course ?? "main", name: values.name, description: values.description, order: order ?? 0, allergens },
    errors,
    values,
  );
}

export function menuFormValues(menu: VenueMenu): Record<MenuFormField, string> {
  return {
    name: menu.name,
    variant: menu.variant,
    price_per_person: menu.price_per_person.replace(/\.0+$/, ""),
    description: menu.description,
    is_active: menu.is_active ? "1" : "",
  };
}

export function dishFormValues(dish: VenueDish): Record<DishFormField, string> {
  return {
    course: dish.course,
    name: dish.name,
    description: dish.description,
    order: dish.order === 0 ? "" : String(dish.order),
    allergens: dish.allergens.join(","),
  };
}
