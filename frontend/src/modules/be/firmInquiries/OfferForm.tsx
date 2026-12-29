"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";

import { t } from "@/i18n";
import type { IsoDate } from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Field, Input, Notice, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import type { OfferErrors, OfferField, OfferValues } from "./offer";
import { saveOfferAction } from "./offerActions";
import { useShowSuccess } from "./useShowSuccess";

// Формата на офертата. Запазва се като чернова и с непопълнени полета; два бутона — „запази“ и
// „напред към изпращане“. Работи и без JavaScript (Server Action). Без maxLength на текстовете:
// дълъг поставен текст не бива да се отреже мълчаливо — казва се, че е твърде дълъг.

/** Поле за дата: телефонът отваря своя календар, а под надписа денят се чете на български. */
function DateField({
  name,
  label,
  hint,
  error,
  initial,
  min,
}: {
  name: OfferField;
  label: string;
  hint: ReactNode;
  error?: string;
  initial: string;
  min: IsoDate;
}) {
  const [picked, setPicked] = useState(initial);
  const shown = formatDate(picked);
  return (
    <Field
      label={label}
      error={error}
      hint={
        <>
          {hint}
          {shown ? <strong className="block text-ink">{t("firmInquiries.offer.form.chosen", { date: shown })}</strong> : null}
        </>
      }
    >
      <Input name={name} type="date" min={min} defaultValue={initial} onChange={(event) => setPicked(event.target.value)} />
    </Field>
  );
}

export function OfferForm({
  firm,
  inquiry,
  mode,
  currency,
  initial,
  initialErrors,
  wished,
  today,
  cancelHref,
}: {
  firm: number;
  inquiry: number;
  mode: "create" | "change";
  currency: string;
  initial: OfferValues;
  /** При „проверка“: какво липсва още преди първото запазване. */
  initialErrors?: OfferErrors;
  /** Денят, който двойката е посочила, вече на български. */
  wished: string | null;
  today: IsoDate;
  cancelHref: string;
}) {
  const [state, action] = useActionState(saveOfferAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const value = (field: OfferField) => state.values?.[field] ?? initial[field];
  const errors: OfferErrors = state === initialFormState ? (initialErrors ?? {}) : (state.fieldErrors ?? {});
  // Бележката от „проверка“ е само за преди първото изпращане на формата: после говори отговорът.
  const unchecked = state === initialFormState && Object.keys(errors).length > 0;
  const money = (inEuro: "finalPrice" | "deposit") =>
    currency === "EUR"
      ? t(`firmInquiries.offer.form.${inEuro}`)
      : t("firmInquiries.offer.form.otherCurrency", { label: t(`firmInquiries.offer.fields.${inEuro}`), currency });

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-5">
      {unchecked ? <Notice tone="warning">{t("firmInquiries.offer.form.check")}</Notice> : null}
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="inquiry" value={inquiry} />
      <input type="hidden" name="mode" value={mode} />

      <Field label={t("firmInquiries.offer.fields.included")} hint={t("firmInquiries.offer.form.includedHint")} error={errors.included}>
        <Textarea name="included" rows={5} defaultValue={value("included")} />
      </Field>

      <div className="grid items-start gap-5 sm:grid-cols-2">
        <Field label={money("finalPrice")} hint={t("firmInquiries.offer.form.finalPriceHint")} error={errors.final_price}>
          <Input name="final_price" inputMode="decimal" autoComplete="off" defaultValue={value("final_price")} />
        </Field>
        <Field label={money("deposit")} hint={t("firmInquiries.offer.form.depositHint")} error={errors.deposit_amount}>
          <Input name="deposit_amount" inputMode="decimal" autoComplete="off" defaultValue={value("deposit_amount")} />
        </Field>
      </div>

      <div className="grid items-start gap-5 sm:grid-cols-2">
        <DateField
          key={value("performance_date")}
          name="performance_date"
          label={t("firmInquiries.offer.fields.performance")}
          hint={
            wished
              ? t("firmInquiries.offer.form.performanceHintWished", { date: wished })
              : t("firmInquiries.offer.form.performanceHint")
          }
          error={errors.performance_date}
          initial={value("performance_date")}
          min={today}
        />
        <DateField
          key={`until-${value("valid_until")}`}
          name="valid_until"
          label={t("firmInquiries.offer.fields.validUntil")}
          hint={t("firmInquiries.offer.form.validUntilHint")}
          error={errors.valid_until}
          initial={value("valid_until")}
          min={today}
        />
      </div>

      <Field label={t("firmInquiries.offer.form.note")} hint={t("firmInquiries.offer.form.noteHint")} error={errors.withdrawal_note}>
        <Textarea name="withdrawal_note" rows={3} defaultValue={value("withdrawal_note")} />
      </Field>

      <Field label={t("firmInquiries.offer.form.message")} hint={t("firmInquiries.offer.form.messageHint")} error={errors.message}>
        <Textarea name="message" rows={3} defaultValue={value("message")} />
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="lg" name="then" value="preview">
          {t("firmInquiries.offer.form.next")}
        </SubmitButton>
        <SubmitButton size="lg" variant="quiet" name="then" value="stay">
          {t("firmInquiries.offer.form.save")}
        </SubmitButton>
        <ButtonLink href={cancelHref} prefetch={false} variant="link">
          {t("firmInquiries.back.inquiry")}
        </ButtonLink>
      </div>
    </form>
  );
}
