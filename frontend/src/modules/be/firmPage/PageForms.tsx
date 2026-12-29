"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, Textarea, useFocusOnError, type SelectOption } from "@/ui";

import { saveDetailsAction, savePlaceAction } from "./actions";
import { ADDRESS_MAX, NAME_MAX, PHONE_MAX, WEBSITE_MAX } from "./form";
import { useShowSuccess } from "../firmInquiries/useShowSuccess";

// Двете форми на „Страница на фирмата“. Работят и без JavaScript (Server Actions) и остават на
// екрана след запис — бележката стои над полетата на своята форма.

type SaveAction = (prev: FormState, formData: FormData) => Promise<FormState>;

function useSaveForm(save: SaveAction, initial: Record<string, string>) {
  const [state, action] = useActionState(save, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const value = (name: string) => state.values?.[name] ?? initial[name] ?? "";
  const note = state.message ? (
    <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
      {state.message}
    </Notice>
  ) : null;
  return { action, formRef, value, note, errors: state.fieldErrors ?? {} };
}

export function PlaceForm({
  firm,
  initial,
  cities,
  venue,
  approved,
}: {
  firm: number;
  initial: Record<string, string>;
  cities: readonly SelectOption[];
  venue: boolean;
  /** Одобрена страница: смяната на име, град или адрес я връща за проверка. */
  approved: boolean;
}) {
  const { action, formRef, value, note, errors } = useSaveForm(savePlaceAction, initial);
  // Полето за адреса стои в своя група (div): още един блок към същата форма се добавя в нея,
  // точно под полето.
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {note}
      <input type="hidden" name="firm" value={firm} />
      <Field label={t("firmPage.page.place.name")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="organization" defaultValue={value("name")} />
      </Field>
      <Field label={t("firmPage.page.place.city")} error={errors.city} required>
        <Select name="city" options={cities} defaultValue={value("city")} />
      </Field>
      <div className="flex flex-col gap-4">
        <Field
          label={t("firmPage.page.place.address")}
          hint={t(venue ? "firmPage.page.place.addressHintVenue" : "firmPage.page.place.addressHint")}
          error={errors.address}
        >
          <Input name="address" maxLength={ADDRESS_MAX} autoComplete="street-address" defaultValue={value("address")} />
        </Field>
      </div>
      {approved ? (
        <Notice tone="warning">{t("firmPage.page.place.warning")}</Notice>
      ) : null}
      <div>
        <SubmitButton size="lg">{t(approved ? "firmPage.page.place.submitCheck" : "firmPage.page.place.submit")}</SubmitButton>
      </div>
    </form>
  );
}

export function DetailsForm({
  firm,
  initial,
  currency,
  venueHint,
}: {
  firm: number;
  initial: Record<string, string>;
  currency: string;
  /** Само за ресторант: какво пише на страницата, когато цените са празни. */
  venueHint: string | null;
}) {
  const { action, formRef, value, note, errors } = useSaveForm(saveDetailsAction, initial);
  const priceLabel = (euro: string, other: "firmPage.page.details.priceFromOther" | "firmPage.page.details.priceToOther") =>
    currency === "EUR" ? euro : t(other, { currency });
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {note}
      <input type="hidden" name="firm" value={firm} />
      <Field
        label={t("firmPage.page.details.description")}
        hint={t("firmPage.page.details.descriptionHint")}
        error={errors.description}
      >
        <Textarea name="description" rows={6} defaultValue={value("description")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("firmPage.page.details.phone")} hint={t("firmPage.page.details.phoneHint")} error={errors.phone}>
          <Input name="phone" type="tel" maxLength={PHONE_MAX} autoComplete="tel" defaultValue={value("phone")} />
        </Field>
        <Field label={t("firmPage.page.details.website")} hint={t("firmPage.page.details.websiteHint")} error={errors.website}>
          <Input name="website" inputMode="url" maxLength={WEBSITE_MAX} autoComplete="url" defaultValue={value("website")} />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-16 font-bold">{t("firmPage.page.details.prices")}</legend>
        <p className="text-13 text-muted">{t("firmPage.page.details.priceHint")}</p>
        {venueHint ? <p className="text-13 text-muted">{venueHint}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={priceLabel(t("firmPage.page.details.priceFrom"), "firmPage.page.details.priceFromOther")} error={errors.price_from}>
            <Input name="price_from" inputMode="decimal" autoComplete="off" defaultValue={value("price_from")} />
          </Field>
          <Field label={priceLabel(t("firmPage.page.details.priceTo"), "firmPage.page.details.priceToOther")} error={errors.price_to}>
            <Input name="price_to" inputMode="decimal" autoComplete="off" defaultValue={value("price_to")} />
          </Field>
        </div>
      </fieldset>
      <div>
        <SubmitButton size="lg">{t("firmPage.page.details.submit")}</SubmitButton>
      </div>
    </form>
  );
}
