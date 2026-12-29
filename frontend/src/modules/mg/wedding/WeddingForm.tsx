"use client";

import { useActionState, useEffect, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, useFocusOnError, type SelectOption } from "@/ui";

import { createWeddingAction, updateWeddingAction } from "./actions";
import { TITLE_MAX, type WeddingFormField } from "./form";

// Формата за сватбата: „create“ — нова сватба; „edit“ — основните данни на съществуваща.
// Полетата без JavaScript също работят (Server Action). Без град, ако списъкът не дойде;
// без бюджет, ако човекът няма право да го сменя — тогава тези полета не се пращат.

export interface WeddingFormProps {
  mode: "create" | "edit";
  /** Само за edit. */
  weddingId?: number;
  /** Началните стойности (за edit — от сватбата). */
  initial?: Partial<Record<WeddingFormField, string>>;
  /** Градовете от сървъра; null — списъкът не се зареди. */
  cityOptions: readonly SelectOption[] | null;
  showBudget: boolean;
  /** Най-ранната дата за избор (днес) — само при нова сватба. */
  minDate?: string;
}

export function WeddingForm({ mode, weddingId, initial, cityOptions, showBudget, minDate }: WeddingFormProps) {
  const [state, action] = useActionState(mode === "create" ? createWeddingAction : updateWeddingAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  // След запис бележката идва на екрана и взима фокуса: бутонът е най-долу и на телефон тя
  // остава над видимото — човек не разбира, че е записано, и натиска втори път (както в TaskForm).
  useEffect(() => {
    if (!state.ok || !state.message) return;
    const note = formRef.current?.querySelector<HTMLElement>('[role="status"]');
    if (!note) return;
    note.tabIndex = -1;
    const timer = window.setTimeout(() => {
      note.scrollIntoView?.({ block: "nearest" });
      note.focus({ preventScroll: true });
    });
    return () => window.clearTimeout(timer);
  }, [state]);
  const value = (field: WeddingFormField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  // Град, който вече не е в списъка (екипът го е изключил), остава избран — иначе
  // всяко „Запази“ би изтрило града на сватбата.
  const city = value("city");
  const cities =
    cityOptions && city !== "" && !cityOptions.some((option) => option.value === city)
      ? [...cityOptions, { value: city, label: city }]
      : cityOptions;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      {mode === "edit" && weddingId !== undefined ? <input type="hidden" name="id" value={weddingId} /> : null}

      <Field label={t("wedding.create.titleLabel")} hint={t("wedding.create.titleHint")} error={errors.title} required>
        <Input name="title" maxLength={TITLE_MAX} autoComplete="off" defaultValue={value("title")} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("wedding.create.dateLabel")} hint={t("wedding.create.dateHint")} error={errors.date}>
          <Input name="date" type="date" min={mode === "create" ? minDate : undefined} defaultValue={value("date")} />
        </Field>

        {cities ? (
          <Field label={t("wedding.create.cityLabel")} error={errors.city}>
            <Select name="city" options={cities} placeholder={t("wedding.create.cityNone")} defaultValue={city} />
          </Field>
        ) : (
          <Notice tone="warning">{t("wedding.create.citiesFailed")}</Notice>
        )}

        <Field label={t("wedding.create.guestsLabel")} hint={t("wedding.create.guestsHint")} error={errors.expected_guests}>
          <Input
            name="expected_guests"
            type="number"
            inputMode="numeric"
            min={0}
            max={99999}
            step={1}
            defaultValue={value("expected_guests")}
          />
        </Field>

        {showBudget ? (
          <Field label={t("wedding.create.budgetLabel")} hint={t("wedding.create.budgetHint")} error={errors.budget_total}>
            <Input name="budget_total" inputMode="decimal" autoComplete="off" defaultValue={value("budget_total")} />
          </Field>
        ) : null}
      </div>

      <div>
        <SubmitButton size="lg">{mode === "create" ? t("wedding.create.submit") : t("wedding.edit.submit")}</SubmitButton>
      </div>
    </form>
  );
}
