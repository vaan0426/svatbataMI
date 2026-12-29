"use client";

import { useActionState, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import { ButtonLink, Field, Input, Notice, SubmitButton, Textarea, useFocusOnError, type ButtonVariant } from "@/ui";

import { amountInput, NOTE_MAX, REASON_MAX } from "./form";

// Формите на отделните стъпки. Действието и скритите номера идват отвън, за да ги ползват и
// двете страни (двойката и фирмата). Работят и без JavaScript (Server Actions).

export type DealFormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

function useDealForm(action: DealFormAction) {
  const [state, formAction] = useActionState(action, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return { state, formAction, formRef };
}

function Hidden({ ids }: { ids: Record<string, number> }) {
  return Object.entries(ids).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

function Buttons({
  submit,
  keep,
  cancelHref,
  variant = "primary",
}: {
  submit: string;
  keep: string;
  cancelHref: string;
  variant?: ButtonVariant;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <SubmitButton variant={variant} size="lg">
        {submit}
      </SubmitButton>
      <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
        {keep}
      </ButtonLink>
    </div>
  );
}

/** Отбелязване на сума по вноска: сумата (предлага се остатъкът), денят и бележка по желание. */
export function MarkForm({
  action,
  ids,
  currency,
  left,
  today,
  noteHint,
  cancelHref,
}: {
  action: DealFormAction;
  ids: Record<string, number>;
  currency: string;
  /** Неотбелязаното по вноската, както го дава сървърът. */
  left: string;
  /** Днес в България, „ГГГГ-ММ-ДД“ — по-късен ден не се избира. */
  today: string;
  /** Под бележката: коя страна я вижда. */
  noteHint: string;
  cancelHref: string;
}) {
  const { state, formAction, formRef } = useDealForm(action);
  const errors = state.fieldErrors ?? {};
  return (
    <form ref={formRef} action={formAction} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <Hidden ids={ids} />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={currency === "EUR" ? t("deals.markStep.amount") : t("deals.markStep.amountOther", { currency })}
          hint={t("deals.markStep.amountHint")}
          error={errors.amount}
          required
        >
          <Input name="amount" inputMode="decimal" autoComplete="off" defaultValue={state.values?.amount ?? amountInput(left)} />
        </Field>
        <Field label={t("deals.markStep.date")} hint={t("deals.markStep.dateHint")} error={errors.moved_on} required>
          <Input name="moved_on" type="date" max={today} defaultValue={state.values?.moved_on ?? today} />
        </Field>
      </div>
      <Field label={t("deals.markStep.note")} hint={noteHint} error={errors.note}>
        <Input name="note" maxLength={NOTE_MAX} autoComplete="off" defaultValue={state.values?.note ?? ""} />
      </Field>
      <Buttons submit={t("deals.markStep.submit")} keep={t("common.cancel")} cancelHref={cancelHref} />
    </form>
  );
}

/** Потвърждаване или връщане на отметка: какво става и двата бутона. */
export function AnswerForm({
  action,
  ids,
  lines,
  submitLabel,
  keepLabel,
  variant,
  cancelHref,
  children,
}: {
  action: DealFormAction;
  ids: Record<string, number>;
  /** Какво става — изреченията над бутоните. */
  lines: string[];
  submitLabel: string;
  /** Връщане без действие. Не „Откажете“: до чужда отметка се чете като „отхвърлям я“. */
  keepLabel: string;
  variant?: ButtonVariant;
  cancelHref: string;
  /** Отметката, за която е стъпката. */
  children?: ReactNode;
}) {
  const { state, formAction, formRef } = useDealForm(action);
  return (
    <>
      {children}
      {lines.map((line) => (
        <p key={line} className="text-16">
          {line}
        </p>
      ))}
      <form ref={formRef} action={formAction} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <Hidden ids={ids} />
        <Buttons submit={submitLabel} keep={keepLabel} cancelHref={cancelHref} variant={variant} />
      </form>
    </>
  );
}

/** Отмяна на сделка: какво следва, после задължителна причина и изричен бутон. */
export function CancelForm({
  action,
  ids,
  lines,
  reasonHint,
  cancelHref,
}: {
  action: DealFormAction;
  ids: Record<string, number>;
  /** Какво става с отмяната — изреченията над причината. */
  lines: string[];
  /** Под причината: коя страна я вижда. */
  reasonHint: string;
  cancelHref: string;
}) {
  const { state, formAction, formRef } = useDealForm(action);
  return (
    <>
      {lines.map((line) => (
        <p key={line} className="text-16">
          {line}
        </p>
      ))}
      <form ref={formRef} action={formAction} noValidate className="flex flex-col gap-4">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <Hidden ids={ids} />
        <Field label={t("deals.cancel.reason")} hint={reasonHint} error={state.fieldErrors?.reason} required>
          <Textarea name="reason" maxLength={REASON_MAX} rows={4} defaultValue={state.values?.reason ?? ""} />
        </Field>
        <Buttons submit={t("deals.cancel.submit")} keep={t("deals.cancel.keep")} cancelHref={cancelHref} variant="danger" />
      </form>
    </>
  );
}
