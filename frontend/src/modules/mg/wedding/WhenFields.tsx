"use client";

import { useId } from "react";

import { dictionary, t } from "@/i18n";
import { parseIsoDate } from "@/lib/format";
import { Checkbox, cx, Field, Input, RadioCards, Select } from "@/ui";

import { dayField } from "./form";
import {
  SEASONS,
  SEASONS_MAX,
  seasonCode,
  seasonLastDay,
  seasonName,
  seasonYearText,
  WHEN_FORMS,
  type WhenForm,
} from "./when";

// „Кога ще е сватбата?“ в „Основни данни“: един избор от шест и само неговите полета.
// Скриването е само с CSS (:has) — работи и без JavaScript; сървърът на сайта чете само
// полетата на избраното. Браузър без :has показва всички полета.

// Класовете са изписани цели, за да ги намери Tailwind.
const HIDDEN_UNLESS: Record<WhenForm, string> = {
  exact: "group-has-[input[name=when][value=exact]:not(:checked)]/when:hidden",
  month: "group-has-[input[name=when][value=month]:not(:checked)]/when:hidden",
  dates: "group-has-[input[name=when][value=dates]:not(:checked)]/when:hidden",
  period: "group-has-[input[name=when][value=period]:not(:checked)]/when:hidden",
  seasons: "group-has-[input[name=when][value=seasons]:not(:checked)]/when:hidden",
  unknown: "group-has-[input[name=when][value=unknown]:not(:checked)]/when:hidden",
};

/** Колко години напред се предлагат за месец и за сезон. */
const MONTH_YEARS = 6;
const SEASON_YEARS = 3;

export interface WhenFieldsProps {
  value: (field: string) => string;
  errors: Record<string, string>;
  /** Колко възможни дни се предлагат. */
  maxDays: number;
  /** Днес ("ГГГГ-ММ-ДД") — идва от сървъра на сайта. */
  today: string;
}

function years(from: number, count: number, more: number[]): number[] {
  const all = new Set([...Array.from({ length: count }, (_, index) => from + index), ...more.filter(Boolean)]);
  return [...all].sort((a, b) => a - b);
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Подсказката и грешката на една група полета: групата чете и двете, полетата ѝ — грешката. */
function described(id: string, group: string, error: string | undefined) {
  const hintId = `${id}-${group}-hint`;
  const errorId = error ? `${id}-${group}-error` : undefined;
  return { hintId, errorId, both: errorId ? `${hintId} ${errorId}` : hintId };
}

function GroupError({ id, text }: { id: string | undefined; text: string | undefined }) {
  return text ? (
    <p id={id} role="alert" data-invalid tabIndex={-1} className="text-14 font-semibold text-error">
      {text}
    </p>
  ) : null;
}

export function WhenFields({ value, errors, maxDays, today }: WhenFieldsProps) {
  const thisYear = parseIsoDate(today)?.year ?? new Date().getFullYear();
  const kind = value("when") || (value("date") ? "exact" : "unknown");

  // Записани дни над днешната граница (екипът я е намалил) също се виждат.
  let dayCount = maxDays;
  while (value(dayField(dayCount + 1))) dayCount += 1;
  const chosenSeasons = value("season").split(",").filter(Boolean);
  const chosenYears = chosenSeasons.map((code) => seasonCode(code)?.year ?? 0);
  // Сървърът праща една грешка за дните и за сезоните: тя е на избраната група.
  const daysError = kind === "seasons" ? undefined : errors.date_choices;
  const seasonsError = kind === "seasons" ? errors.date_choices : undefined;
  const id = useId();
  const daysIds = described(id, "days", daysError);
  const seasonsIds = described(id, "seasons", seasonsError);
  // Миналите сезони не се предлагат (избраните остават). Зимата от миналата година още тече
  // през януари и февруари, затова се тръгва от нея.
  const seasonChoices = years(thisYear - 1, SEASON_YEARS + 1, chosenYears).flatMap((year) =>
    SEASONS.map((season) => ({ year, season, code: `${year}-${season}` })).filter(
      (choice) => chosenSeasons.includes(choice.code) || seasonLastDay(choice) >= today,
    ),
  );

  return (
    <div className="group/when flex flex-col gap-3">
      <RadioCards
        name="when"
        legend={t("wedding.ranges.when.legend")}
        // Заглавието на въпроса — както на другите три.
        className="[&>legend]:text-16 [&>legend]:text-ink"
        options={WHEN_FORMS.map((form) => ({ value: form, label: t(`wedding.ranges.when.kinds.${form}`) }))}
        defaultValue={kind}
        error={errors.date_form}
      />

      <div className={cx("flex flex-col gap-3", HIDDEN_UNLESS.exact)}>
        <Field label={t("wedding.create.dateLabel")} error={errors.date} className="sm:max-w-72">
          <Input name="date" type="date" defaultValue={value("date")} />
        </Field>
      </div>

      <div className={cx("grid gap-3 sm:grid-cols-2", HIDDEN_UNLESS.month)}>
        <Field label={t("wedding.ranges.when.month")} error={errors.month}>
          <Select
            name="month"
            placeholder={t("wedding.ranges.when.choose")}
            options={dictionary.common.date.months.map((name, index) => ({
              value: String(index + 1),
              label: capitalized(name),
            }))}
            defaultValue={value("month")}
          />
        </Field>
        <Field label={t("wedding.ranges.when.monthYear")}>
          <Select
            name="month_year"
            options={years(thisYear, MONTH_YEARS, [Number(value("month_year"))]).map((year) => ({
              value: String(year),
              label: String(year),
            }))}
            defaultValue={value("month_year") || String(thisYear + 1)}
          />
        </Field>
      </div>

      <fieldset aria-describedby={daysIds.both} className={cx("flex min-w-0 flex-col gap-2", HIDDEN_UNLESS.dates)}>
        <legend className="sr-only">{t("wedding.ranges.when.kinds.dates")}</legend>
        <p id={daysIds.hintId} className="text-13 text-muted">
          {t("wedding.ranges.when.daysHint", { max: maxDays })}
        </p>
        <GroupError id={daysIds.errorId} text={daysError} />
        <input type="hidden" name="date_choices_max" value={maxDays} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: dayCount }, (_, index) => (
            <Field key={index} label={t("wedding.ranges.when.day", { number: index + 1 })}>
              <Input
                name="date_choice"
                type="date"
                aria-describedby={daysIds.errorId}
                aria-invalid={daysError ? true : undefined}
                defaultValue={value(dayField(index + 1))}
              />
            </Field>
          ))}
        </div>
      </fieldset>

      <div className={cx("grid gap-3 sm:grid-cols-2", HIDDEN_UNLESS.period)}>
        <Field label={t("wedding.ranges.when.periodFrom")} error={errors.date_from}>
          <Input name="date_from" type="date" defaultValue={value("date_from")} />
        </Field>
        <Field label={t("wedding.ranges.when.periodTo")} error={errors.date_to}>
          <Input name="date_to" type="date" defaultValue={value("date_to")} />
        </Field>
      </div>

      <fieldset
        aria-describedby={seasonsIds.both}
        className={cx("flex min-w-0 flex-col gap-2", HIDDEN_UNLESS.seasons)}
      >
        <legend className="sr-only">{t("wedding.ranges.when.kinds.seasons")}</legend>
        <p id={seasonsIds.hintId} className="text-13 text-muted">
          {t("wedding.ranges.when.seasonsHint", { max: SEASONS_MAX })}
        </p>
        <GroupError id={seasonsIds.errorId} text={seasonsError} />
        <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
          {seasonChoices.map(({ year, season, code }) => (
            <Checkbox
              key={code}
              name="season"
              value={code}
              defaultChecked={chosenSeasons.includes(code)}
              aria-describedby={seasonsIds.errorId}
              data-invalid={seasonsError ? "" : undefined}
              label={`${capitalized(seasonName(season))} ${seasonYearText({ year, season })}`}
            />
          ))}
        </div>
      </fieldset>

      <div className={HIDDEN_UNLESS.unknown}>
        <p className="text-14 text-muted">{t("wedding.ranges.when.unknownNote")}</p>
      </div>
    </div>
  );
}
