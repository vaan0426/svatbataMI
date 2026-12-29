"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import { ButtonLink, Field, Input, Notice, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { chooseFirmAction, typeFirmAction } from "./actions";
import { CITY_MAX, FIRM_NAME_MAX, NOTE_MAX, PHONE_MAX, WEBSITE_MAX } from "./firmForm";

// Формите на стъпките „Избрахме тази“ и „Впиши фирма“. Работят и без JavaScript.

export interface AmountValues {
  agreed: string;
  paid: string;
  due_date: string;
}

export interface AmountsProps {
  /** Какво е вписано досега; null — разходите не се заредиха. */
  initial: AmountValues | null;
  /** Залата и храната не са ред в разходите: суми не се питат. */
  venue: boolean;
  /** Вписаните суми са записани за друга фирма — тази, която сега се сменя. */
  otherFirm: boolean;
}

interface StepProps {
  wedding: number;
  task: number;
  /** Изгледът на списъка, към който да се върнем. */
  view: Record<string, string>;
  cancelHref: string;
  amounts: AmountsProps;
}

function Hidden({ fields }: { fields: Record<string, string | number> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}

function Amounts({ state, initial, venue, otherFirm }: AmountsProps & { state: FormState }) {
  if (venue) return <p className="text-14 text-muted">{t("tasks.firm.venueNoAmounts")}</p>;
  const value = (field: keyof AmountValues) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  const kept = initial !== null && Object.values(initial).some(Boolean);
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1 text-16 font-bold">{t("tasks.firm.amountsTitle")}</legend>
      <p className="text-14 text-muted">{t("tasks.firm.amountsLead")}</p>
      {initial === null ? <p className="text-14 font-semibold">{t("tasks.firm.amountsUnknown")}</p> : null}
      {kept && otherFirm ? <Notice tone="warning">{t("tasks.firm.amountsStale")}</Notice> : null}
      {kept && !otherFirm ? <p className="text-14 font-semibold">{t("tasks.firm.amountsKept")}</p> : null}
      {(["agreed", "paid", "due_date"] as const).map((field) =>
        initial?.[field] ? <input key={field} type="hidden" name={`had_${field}`} value="1" /> : null,
      )}
      <div className="grid items-start gap-4 sm:grid-cols-3">
        <Field label={t("tasks.firm.agreedLabel")} hint={t("tasks.firm.amountHint")} error={errors.agreed}>
          <Input name="agreed" inputMode="decimal" autoComplete="off" defaultValue={value("agreed")} />
        </Field>
        <Field label={t("tasks.firm.paidLabel")} hint={t("tasks.firm.amountHint")} error={errors.paid}>
          <Input name="paid" inputMode="decimal" autoComplete="off" defaultValue={value("paid")} />
        </Field>
        <Field label={t("tasks.firm.dueLabel")} error={errors.due_date}>
          <Input name="due_date" type="date" defaultValue={value("due_date")} />
        </Field>
      </div>
    </fieldset>
  );
}

function Buttons({ submit, cancelHref }: { submit: string; cancelHref: string }) {
  return (
    <div className="flex flex-wrap gap-3">
      <SubmitButton size="lg">{submit}</SubmitButton>
      <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
        {t("common.cancel")}
      </ButtonLink>
    </div>
  );
}

export function ChooseFirmForm({ wedding, task, business, view, cancelHref, amounts }: StepProps & { business: number }) {
  const [state, action] = useActionState(chooseFirmAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <Hidden fields={{ wedding, task, business, ...view }} />
      <Amounts state={state} {...amounts} />
      <p className="text-14">{t("tasks.firm.willClose")}</p>
      <Buttons submit={t("tasks.firm.choose")} cancelHref={cancelHref} />
    </form>
  );
}

export interface TypedValues {
  name: string;
  city: string;
  phone: string;
  website: string;
  note: string;
}

export function TypeFirmForm({
  wedding,
  task,
  view,
  cancelHref,
  amounts,
  initial,
  needsCity,
}: StepProps & { initial: TypedValues; needsCity: boolean }) {
  const [state, action] = useActionState(typeFirmAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (field: keyof TypedValues) => state.values?.[field] ?? initial[field];
  const errors = state.fieldErrors ?? {};
  // Кои контакти формата показва попълнени и за коя фирма — за изтритите (firmForm.ts).
  const had = (["phone", "website", "note"] as const).filter((field) => initial[field]);

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <Hidden fields={{ wedding, task, ...view, ...(needsCity ? { needs_city: "1" } : {}) }} />
      {had.length > 0 ? (
        <Hidden
          fields={{
            was_name: initial.name,
            was_city: initial.city,
            ...Object.fromEntries(had.map((field) => [`had_${field}`, "1"])),
          }}
        />
      ) : null}
      <Field label={t("tasks.firm.nameLabel")} error={errors.name} required>
        <Input name="name" maxLength={FIRM_NAME_MAX} autoComplete="off" defaultValue={value("name")} />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={t("tasks.firm.cityLabel")}
          hint={needsCity ? undefined : t("tasks.firm.cityHint")}
          error={errors.city}
          required={needsCity}
        >
          <Input name="city" maxLength={CITY_MAX} autoComplete="off" defaultValue={value("city")} />
        </Field>
        <Field label={t("tasks.firm.phoneLabel")} error={errors.phone}>
          <Input name="phone" type="tel" maxLength={PHONE_MAX} autoComplete="off" defaultValue={value("phone")} />
        </Field>
      </div>
      <Field label={t("tasks.firm.websiteLabel")} hint={t("tasks.firm.websiteHint")} error={errors.website}>
        <Input name="website" inputMode="url" maxLength={WEBSITE_MAX} autoComplete="off" defaultValue={value("website")} />
      </Field>
      <Field label={t("tasks.firm.noteLabel")} hint={t("tasks.firm.noteHint")} error={errors.note}>
        <Textarea name="note" rows={3} maxLength={NOTE_MAX} defaultValue={value("note")} />
      </Field>
      <Amounts state={state} {...amounts} />
      <p className="text-14">{t("tasks.firm.willClose")}</p>
      <Buttons submit={t("tasks.firm.submitType")} cancelHref={cancelHref} />
    </form>
  );
}
