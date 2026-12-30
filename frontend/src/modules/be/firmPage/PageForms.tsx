"use client";

import { useActionState, useRef, useState } from "react";

import { t } from "@/i18n";
import type { ChangeState } from "@/lib/api/firmPage";
import { initialFormState, type FormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { saveDetailsAction, savePlaceAction } from "./actions";
import { ADDRESS_MAX, NAME_MAX, PHONE_MAX, WEBSITE_MAX } from "./form";
import { useShowSuccess } from "../firmInquiries/useShowSuccess";
import { PlacePicker, type PlacePickerProps, type WaitingPlace } from "../map/PlacePicker";

// Двете форми на „Страница на фирмата“. Работят и без JavaScript (Server Actions) и остават на
// екрана след запис — бележката стои над полетата на своята форма.

type SaveAction = (prev: FormState, formData: FormData) => Promise<FormState>;

export function useSaveForm(save: SaveAction, initial: Record<string, string>) {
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
  // Последният успешен запис: неуспешен опит след него не го сменя.
  const [saved, setSaved] = useState<FormState | null>(null);
  if (state.ok && state !== saved) setSaved(state);
  return { action, formRef, value, note, errors: state.fieldErrors ?? {}, saved };
}

/** Град с центъра си — за картата под адреса. */
export type FormTown = PlacePickerProps["town"] & { slug: string };

export function PlaceForm({
  firm,
  initial,
  cities,
  venue,
  approved,
  change = "",
  placeWaits,
  pin,
}: {
  firm: number;
  initial: Record<string, string>;
  /** Градовете за избор; градът на фирмата винаги е сред тях. */
  cities: readonly FormTown[];
  venue: boolean;
  /** Одобрена страница: новите име, град или адрес чакат преглед. */
  approved: boolean;
  /** Има ли чакаща или върната промяна. */
  change?: "" | ChangeState;
  /** Чака нов град или адрес: точката във формата е за него. */
  placeWaits?: WaitingPlace;
  /** Точката на картата, както сървърът я е записал. */
  pin: Pick<PlacePickerProps, "styleUrl" | "latitude" | "longitude" | "source" | "byAddress" | "reason">;
}) {
  const { action, formRef, value, note, errors, saved } = useSaveForm(savePlaceAction, initial);
  // Избраният град, още преди записа: картата под адреса отива при него.
  const [chosen, setChosen] = useState(initial.city);
  const town = cities.find((city) => city.slug === chosen) ?? cities[0]!;
  // След запис или отказ градът е този, който формата вече показва.
  const [shownSave, setShownSave] = useState(saved);
  if (saved !== shownSave) {
    setShownSave(saved);
    if (saved?.values?.city) setChosen(saved.values.city);
  }
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {note}
      <input type="hidden" name="firm" value={firm} />
      {change === "waiting" ? <p className="text-14 font-semibold">{t("firmPage.page.place.waitingNote")}</p> : null}
      <Field label={t("firmPage.page.place.name")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="organization" defaultValue={value("name")} />
      </Field>
      <Field label={t("firmPage.page.place.city")} error={errors.city} required>
        <Select
          // Списъкът пази стария си избор, когато само подразбирането се смени.
          key={value("city")}
          name="city"
          options={cities.map((city) => ({ value: city.slug, label: city.name }))}
          defaultValue={value("city")}
          onChange={(event) => setChosen(event.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-4">
        <Field
          label={t("firmPage.page.place.address")}
          hint={t(venue ? "firmPage.page.place.addressHintVenue" : "firmPage.page.place.addressHint")}
          error={errors.address}
        >
          <Input name="address" maxLength={ADDRESS_MAX} autoComplete="street-address" defaultValue={value("address")} />
        </Field>
        {placeWaits ? <p className="text-14 font-semibold">{t("firmPage.page.place.pinWaits")}</p> : null}
        <PlacePicker
          {...pin}
          town={town}
          error={errors.latitude}
          saved={saved}
          afterCheck={approved}
          waiting={placeWaits}
        />
      </div>
      {approved ? (
        <Notice tone="warning">{t("firmPage.page.place.warning")}</Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SubmitButton size="lg">{t(approved ? "firmPage.page.place.submitCheck" : "firmPage.page.place.submit")}</SubmitButton>
        {change ? (
          // Втори по ред: Enter в поле продължава да значи „запази“.
          <SubmitButton variant="quiet" name="step" value="withdraw">
            {t(change === "waiting" ? "firmPage.page.place.withdraw" : "firmPage.page.place.keepOld")}
          </SubmitButton>
        ) : null}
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
