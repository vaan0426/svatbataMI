"use client";

import { useActionState, useEffect, useRef } from "react";

import { t } from "@/i18n";
import { todayIso } from "@/lib/format";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, useFocusOnError, type SelectOption } from "@/ui";

import { createWeddingAction, updateWeddingAction } from "./actions";
import { TITLE_MAX, type WeddingFormField } from "./form";
import { RangeFields } from "./RangeFields";
import { DATE_CHOICES_DEFAULT } from "./when";
import { WhenFields } from "./WhenFields";

// Формата за сватбата: „create“ — нова сватба; „edit“ — основните данни на съществуваща.
// Полетата без JavaScript също работят (Server Action). Без град, ако списъкът не дойде;
// без бюджет, ако човекът няма право да го сменя — тогава тези полета не се пращат.

export interface WeddingFormProps {
  mode: "create" | "edit";
  /** Само за edit. */
  weddingId?: number;
  /** Началните стойности (за edit — от сватбата, заедно с „кога“ и „от – до“). */
  initial?: Partial<Record<WeddingFormField, string>> & Record<string, string | undefined>;
  /** Градовете от сървъра; null — списъкът не се зареди. */
  cityOptions: readonly SelectOption[] | null;
  showBudget: boolean;
  /** Най-ранната дата за избор (днес) — само при нова сватба. */
  minDate?: string;
  /** Днес според сървъра на сайта — за сезоните при промяна. */
  today?: string;
  /** Нова сватба с полетата на „Основни данни“ („от – до“ и „кога“) — за отговорите. */
  ranges?: boolean;
  /** Грешки при полетата още преди първото изпращане. */
  initialErrors?: Record<string, string>;
  /** Формата е попълнена от отговорите за сватбата: на това устройство или чакащите в профила. */
  fromAnswers?: "device" | "profile";
}

// В „Основни данни“ четирите въпроса (къде, бюджет, гости, кога) са с един размер и вид — този на
// заглавията на бюджета и гостите (RangeFields).
const QUESTION_CITY = "[&>label]:text-16 [&>label]:text-ink";

// Стойностите, от които зависи какво показват полетата за „кога“.
// От тях е ключът на полетата: React не обновява отметките на вече показана форма.
const WHEN_VALUES = [
  "when",
  "date",
  "month",
  "month_year",
  "date_choice_1",
  "date_choice_2",
  "date_choice_3",
  "date_choice_4",
  "date_choice_5",
  "date_from",
  "date_to",
  "season",
];

export function WeddingForm({
  mode,
  weddingId,
  initial,
  cityOptions,
  showBudget,
  minDate,
  today,
  ranges = false,
  initialErrors,
  fromAnswers,
}: WeddingFormProps) {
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
  const value = (field: string) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = (state.ok === undefined ? initialErrors : state.fieldErrors) ?? {};
  // Град, който вече не е в списъка (екипът го е изключил), остава избран — иначе
  // всяко „Запази“ би изтрило града на сватбата.
  const city = value("city");
  const cities =
    cityOptions && city !== "" && !cityOptions.some((option) => option.value === city)
      ? [...cityOptions, { value: city, label: city }]
      : cityOptions;

  // „Основни данни“ пита за мястото с думите от въпросите без регистрация.
  const edit = mode === "edit";
  const long = edit || ranges;
  const cityField = cities ? (
    <Field
      label={t(long ? "setup.city.label" : "wedding.create.cityLabel")}
      hint={long ? t("setup.city.hintLong") : undefined}
      error={errors.city}
      className={long ? QUESTION_CITY : undefined}
    >
      <Select
        name="city"
        options={cities}
        placeholder={t(long ? "setup.city.unknown" : "wedding.create.cityNone")}
        defaultValue={city}
      />
    </Field>
  ) : (
    <Notice tone="warning">{t("wedding.create.citiesFailed")}</Notice>
  );

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      {mode === "edit" && weddingId !== undefined ? <input type="hidden" name="id" value={weddingId} /> : null}
      {fromAnswers ? <input type="hidden" name="from_answers" value={fromAnswers} /> : null}

      <Field label={t("wedding.create.titleLabel")} hint={t("wedding.create.titleHint")} error={errors.title} required>
        <Input name="title" maxLength={TITLE_MAX} autoComplete="off" defaultValue={value("title")} />
      </Field>

      {!long ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("wedding.create.dateLabel")} hint={t("wedding.create.dateHint")} error={errors.date}>
            <Input name="date" type="date" min={minDate} defaultValue={value("date")} />
          </Field>

          {cityField}

          <Field
            label={t("wedding.create.guestsLabel")}
            hint={t("wedding.ranges.guestsCreateHint")}
            error={errors.expected_guests}
          >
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
      ) : (
        // Редът е като във въпросите без регистрация: къде, бюджет, гости, кога.
        <>
          <div className="grid gap-4 sm:grid-cols-2">{cityField}</div>
          <RangeFields value={value} errors={errors} showBudget={showBudget} />
          <WhenFields
            key={WHEN_VALUES.map(value).join("|")}
            value={value}
            errors={errors}
            maxDays={Number(value("date_choices_max")) || DATE_CHOICES_DEFAULT}
            today={today ?? todayIso()}
          />
        </>
      )}

      <div>
        <SubmitButton size="lg">{mode === "create" ? t("wedding.create.submit") : t("wedding.edit.submit")}</SubmitButton>
      </div>
    </form>
  );
}
