"use client";

import { createContext, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { dictionary, t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import { cx, Notice } from "@/ui";

import { busyDayAction } from "./actions";

// Календарът на заетите дни: всеки ден от днес нататък е малка форма с един бутон (работи с
// клавиатура, на телефон и без JavaScript). Състоянието е едно за календара и списъка под него.
// Бутонът не се изключва, докато действието тече: изключен бутон губи фокуса.

export interface DayCell {
  date: string;
  number: number;
  /** Пълната дата с думи — за екранните четци. */
  text: string;
  busy: boolean;
  past: boolean;
  today: boolean;
}

const DaysContext = createContext<{ state: FormState; action: (formData: FormData) => void } | null>(null);

function useDays() {
  const days = useContext(DaysContext);
  if (!days) throw new Error("BusyDays is missing");
  return days;
}

export function BusyDays({ children }: { children: ReactNode }) {
  const [state, action] = useActionState(busyDayAction, initialFormState);
  return <DaysContext value={{ state, action }}>{children}</DaysContext>;
}

/** Бележката след натиснат ден. Мястото ѝ стои винаги, за да я обяви екранният четец. */
export function DayStatus() {
  const { state } = useDays();
  const ref = useRef<HTMLDivElement>(null);
  // От списъка: редът изчезва заедно с бутона, затова фокусът отива на бележката.
  useEffect(() => {
    if (!state.message || state.values?.from !== "list") return;
    ref.current?.scrollIntoView?.({ block: "nearest" });
    ref.current?.focus({ preventScroll: true });
  }, [state]);
  return (
    <div ref={ref} tabIndex={-1} aria-live="polite">
      {state.message ? <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice> : null}
    </div>
  );
}

function PendingButton({ className, label, pressed, children }: { className: string; label: string; pressed?: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      aria-label={label}
      aria-pressed={pressed}
      aria-busy={pending || undefined}
      onClick={(event) => {
        if (pending) event.preventDefault();
      }}
      className={cx(className, pending && "opacity-60")}
    >
      {children}
    </button>
  );
}

function DayForm({ firm, day, step, from, children }: { firm: number; day: string; step: "busy" | "free"; from: string; children: ReactNode }) {
  const { action } = useDays();
  return (
    <form action={action}>
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="from" value={from} />
      {children}
    </form>
  );
}

const CELL = "flex min-h-13 w-full flex-col items-center justify-center rounded-chip border-2 text-16 leading-tight";
const LOOK = {
  free: "border-line bg-surface font-semibold",
  busy: "border-main bg-tint-strong font-extrabold",
  pastFree: "border-transparent text-muted",
  pastBusy: "border-line bg-tint text-muted",
};

/** Таблицата на един месец. Без `firm` (пробният профил) е само за гледане. */
export function MonthGrid({ firm, caption, weeks }: { firm: number | null; caption: string; weeks: (DayCell | null)[][] }) {
  const content = (cell: DayCell) => (
    <>
      <span className={cx(cell.today && "underline decoration-2 underline-offset-4")}>{cell.number}</span>
      {cell.busy ? <span className="text-12 font-bold">{t("firmPage.busy.mark")}</span> : null}
    </>
  );
  return (
    <table className="w-full table-fixed border-separate border-spacing-0.5 sm:border-spacing-1">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {dictionary.firmPage.busy.weekdaysShort.map((short, index) => (
            <th key={short} scope="col" abbr={dictionary.firmPage.busy.weekdays[index]} className="pb-1 text-13 font-bold text-muted">
              <span aria-hidden="true">{short}</span>
              <span className="sr-only">{dictionary.firmPage.busy.weekdays[index]}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week, index) => (
          <tr key={index}>
            {week.map((cell, place) => {
              if (!cell) return <td key={place} />;
              const look = cell.past ? (cell.busy ? LOOK.pastBusy : LOOK.pastFree) : cell.busy ? LOOK.busy : LOOK.free;
              const label = t(cell.busy ? "firmPage.busy.dayBusy" : "firmPage.busy.dayFree", {
                date: cell.today ? t("firmPage.busy.today", { day: cell.text }) : cell.text,
              });
              if (firm === null || cell.past) {
                return (
                  <td key={cell.date} className="p-0 text-center">
                    <span className={cx(CELL, look)}>
                      <span aria-hidden="true" className="contents">
                        {content(cell)}
                      </span>
                      <span className="sr-only">{label}</span>
                    </span>
                  </td>
                );
              }
              return (
                <td key={cell.date} className="p-0">
                  <DayForm firm={firm} day={cell.date} step={cell.busy ? "free" : "busy"} from="grid">
                    <PendingButton label={label} pressed={cell.busy} className={cx(CELL, look, "cursor-pointer hover:border-main")}>
                      {content(cell)}
                    </PendingButton>
                  </DayForm>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** „Освободете“ в списъка под календара. */
export function FreeDayButton({ firm, day, text }: { firm: number; day: string; text: string }) {
  return (
    <DayForm firm={firm} day={day} step="free" from="list">
      <PendingButton
        label={t("firmPage.busy.freeName", { date: text })}
        className="motion-nudge inline-flex min-h-11 items-center rounded-full border border-main bg-surface px-5 text-14 font-bold text-main hover:bg-tint"
      >
        {t("firmPage.busy.free")}
      </PendingButton>
    </DayForm>
  );
}
