"use client";

import { useId } from "react";

import { t } from "@/i18n";
import { formatMonthYear } from "@/lib/format";
import { Field, Input, Select } from "@/ui";

import { isMonth, LIMITS, SEASONS, seasonYears, type SetupFields } from "./answers";

// Подробностите под „Кога“. Всички са във формата; вижда се само избраното — с CSS
// (globals.css: [data-when] и [data-when-detail]), без JavaScript. В браузър без :has() се
// виждат всички, всеки с етикета си; действието чете само избрания вариант.

const block = "flex min-w-0 flex-col gap-2";
const columns = "grid gap-3 @min-[400px]:grid-cols-2";

/** Отметките за сезоните и годината. */
interface DetailProps {
  fields: SetupFields;
  errors: Record<string, string>;
  /** Днес — най-ранният ден за избор. */
  today: string;
}

function Seasons({ fields, errors, today }: DetailProps) {
  const id = `s${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const offered = seasonYears(today).map(String);
  // Записана година, която вече е минала, остава в списъка: иначе полето би се показало празно и
  // следващото изпращане мълчаливо би я изтрило.
  const gone = /^\d{4}$/.test(fields.year) && fields.year < (offered[0] as string);
  const years = gone ? [fields.year, ...offered] : offered;
  return (
    <div data-when-detail="seasons" className={block}>
      <fieldset className="flex min-w-0 flex-col">
        <legend className="mb-1.5 text-13 font-bold text-muted">{t("setup.when.seasons")}</legend>
        <div className="flex flex-wrap gap-x-5">
          {SEASONS.map((season, index) => (
            <label key={season} className="flex min-h-11 cursor-pointer items-center gap-2 text-16">
              <input
                type="checkbox"
                name="season"
                value={season}
                defaultChecked={fields.season.includes(season)}
                aria-describedby={errors.season ? `${id}-error` : undefined}
                // Фокусът при грешка отива на първата отметка.
                data-invalid={errors.season && index === 0 ? "" : undefined}
                className="size-5 shrink-0"
              />
              {t(`setup.seasonNames.${season}`)}
            </label>
          ))}
        </div>
        {errors.season ? (
          <p id={`${id}-error`} className="text-14 font-semibold text-error">
            {errors.season}
          </p>
        ) : null}
      </fieldset>
      <Field
        label={t("setup.when.year")}
        hint={t("setup.when.yearHint")}
        error={errors.year}
        className="[&>p:not([id$=error])]:order-last"
      >
        <Select
          name="year"
          placeholder={t("setup.when.yearUnknown")}
          options={years.map((value) => ({ value, label: value }))}
          defaultValue={fields.year}
          className="max-w-[220px]"
        />
      </Field>
    </div>
  );
}

function ExactDate({ fields, errors, today }: DetailProps) {
  return (
    <div data-when-detail="date" className={block}>
      <Field label={t("setup.when.date")} error={errors.date} className="max-w-[260px]">
        <Input name="date" type="date" min={today} defaultValue={fields.date} />
      </Field>
    </div>
  );
}

/** Няколко възможни дати. */
function Days({ fields, errors, today }: DetailProps) {
  return (
    <div data-when-detail="dates" className={block}>
      <div className={columns}>
        {Array.from({ length: LIMITS.dates }, (_, index) => (
          <Field key={index} label={t("setup.when.day", { number: index + 1 })} error={errors[`day_${index}`]}>
            <Input name="day" type="date" min={today} defaultValue={fields.day[index] ?? ""} className="min-w-0" />
          </Field>
        ))}
      </div>
      <p className="text-13 text-muted">{t("setup.when.daysHint")}</p>
    </div>
  );
}

function Period({ fields, errors, today }: DetailProps) {
  return (
    <div data-when-detail="period" className={block}>
      <div className={columns}>
        <Field label={t("setup.when.periodFrom")} error={errors.period_from}>
          <Input name="period_from" type="date" min={today} defaultValue={fields.period_from} className="min-w-0" />
        </Field>
        <Field label={t("setup.when.periodTo")} error={errors.period_to}>
          <Input name="period_to" type="date" min={today} defaultValue={fields.period_to} className="min-w-0" />
        </Field>
      </div>
    </div>
  );
}

/** Месецът е един списък („юни 2027“): полето за месец на браузъра не работи навсякъде. */
function Month({ fields, errors, today }: DetailProps) {
  const year = Number(today.slice(0, 4));
  const first = Number(today.slice(5, 7)) - 1;
  const months = Array.from({ length: 12 * (LIMITS.yearsAhead + 1) - first }, (_, index) => {
    const month = first + index;
    const value = `${year + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;
    return { value, label: formatMonthYear(`${value}-01`) ?? value };
  });
  // Както при годината: записаният минал месец се вижда, докато човекът не го смени.
  if (isMonth(fields.month) && fields.month < today.slice(0, 7)) {
    months.unshift({ value: fields.month, label: formatMonthYear(`${fields.month}-01`) ?? fields.month });
  }
  return (
    <div data-when-detail="month" className={block}>
      <Field label={t("setup.when.month")} error={errors.month} className="max-w-[260px]">
        <Select name="month" placeholder={t("setup.when.monthUnknown")} options={months} defaultValue={fields.month} />
      </Field>
    </div>
  );
}

export function WhenDetails(props: DetailProps) {
  return (
    <>
      <Seasons {...props} />
      <ExactDate {...props} />
      <Days {...props} />
      <Period {...props} />
      <Month {...props} />
    </>
  );
}
