import { t } from "@/i18n";
import { listBusyDays } from "@/lib/api";
import type { ApiResult } from "@/lib/api/core";
import type { BusyDay, BusyDays } from "@/lib/api/firmPage";
import { formatDate, formatDayMonth, parseIsoDate } from "@/lib/format";
import { BUSY_MONTH_PARAM, EDIT_STEP_PARAM, firmBusyDatesHref } from "@/lib/routes";
import { Card, Notice } from "@/ui";

import { requireOwnFirm } from "../deals/firm/access";

import { NoteForm, RangeForm } from "./BusyForms";
import { BusyDays as DayState, DayStatus, FreeDayButton, MonthGrid, type DayCell } from "./Calendar";
import { LoadFailed } from "./load";
import { daysAfter, firstDayOf, monthOf, monthTitle, monthWeeks, parseMonth, shiftMonth } from "./month";
import { ScreenHead, ScreenNotes, TextLink } from "./parts";
import { DONE, editStep, readDone, readMarked, type Query } from "./steps";

// „Заети дни“ (модул BE) — за всеки вид фирма: календар по месеци, списък с бележките и формата
// за няколко дни. Бележките идват само от адреса на собственика и никога не се пазят.
// Пробният профил вижда календара без бутони.

/** Колко дни напред се търси следващият зает ден (сървърът дава най-много 400 наведнъж). */
const LOOK_AHEAD_DAYS = 365;

function cells(month: string, data: BusyDays): (DayCell | null)[][] {
  const busy = new Set(data.dates.map((day) => day.date));
  return monthWeeks(month).map((week) =>
    week.map((date) =>
      date === null
        ? null
        : {
            date,
            number: parseIsoDate(date)?.day ?? 0,
            text: formatDate(date) ?? date,
            busy: busy.has(date),
            past: date < data.today || date > data.last_day,
            today: date === data.today,
          },
    ),
  );
}

interface Shown {
  month: string;
  data: BusyDays;
  /** Следващият зает ден след показания месец, когато в него няма предстоящи. */
  next: BusyDay | null;
}

/**
 * Кой месец се показва и какво има в него. Месецът от адреса се държи между днешния и
 * последния за отбелязване. Пробният профил, чийто текущ месец вече няма зает ден, отваря
 * месеца на следващия — за да не гледа празен календар.
 */
async function readMonth(
  token: string,
  firm: number,
  asked: string | null,
  openAtBusy: boolean,
): Promise<ApiResult<Shown>> {
  const month = async (key: string | null) => listBusyDays(token, firm, key ? { from: firstDayOf(key) } : {});
  let result = await month(asked);
  if (!result.ok) return result;
  const first = monthOf(result.data.today);
  const last = monthOf(result.data.last_day);
  let shown = asked === null || asked < first ? first : asked > last ? last : asked;
  if (shown !== (asked ?? first)) {
    result = await month(shown);
    if (!result.ok) return result;
  }

  let next: BusyDay | null = null;
  const { today, last_day: lastDay } = result.data;
  if (shown < last && !result.data.dates.some((day) => day.date >= today)) {
    const from = firstDayOf(shiftMonth(shown, 1));
    const ahead = await listBusyDays(token, firm, { from, to: daysAfter(from, LOOK_AHEAD_DAYS) });
    next = ahead.ok ? (ahead.data.dates.find((day) => day.date <= lastDay) ?? null) : null;
    if (next && openAtBusy && asked === null) {
      shown = monthOf(next.date);
      next = null;
      result = await month(shown);
      if (!result.ok) return result;
    }
  }
  return { ok: true, data: { month: shown, data: result.data, next } };
}

export async function BusyDatesScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnFirm(rawFirm);
  const writes = canWrite && !unverified;
  const asked = parseMonth(query[BUSY_MONTH_PARAM]);
  const result = await readMonth(token, firm.id, asked, session.isDemo);
  if (!result.ok) {
    return (
      <LoadFailed failure={result} title={t("firmPage.pages.busy")} eyebrow={firm.name} retryHref={firmBusyDatesHref(firm.id, asked)} />
    );
  }
  const { month, data, next } = result.data;
  const title = monthTitle(month);
  const base = firmBusyDatesHref(firm.id, month);
  const previousMonth = month > monthOf(data.today) ? shiftMonth(month, -1) : null;
  const nextMonth = month < monthOf(data.last_day) ? shiftMonth(month, 1) : null;
  const editing = writes ? editStep(query) : "";

  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={firm.name} title={t("firmPage.pages.busy")} lead={t("firmPage.busy.lead")} demo={session.isDemo} />
      <ScreenNotes done={readMarked(query) ?? readDone(query, [DONE.noteSaved])} unverified={unverified} />
      <Notice>
        {firm.category === "venue" ? <p className="font-bold">{t("firmPage.busy.venue")}</p> : null}
        <p>{t("firmPage.busy.private")}</p>
        <p>{t("firmPage.busy.delay")}</p>
      </Notice>

      <DayState>
        <section aria-labelledby="month-title" className="flex max-w-3xl flex-col gap-3">
          <Card padding="none" className="p-2 sm:p-5">
            <h2 id="month-title" className="px-1 pt-1 text-21">
              {title}
            </h2>
            <nav aria-label={t("firmPage.busy.calendar", { month: title })} className="flex flex-wrap justify-between gap-x-4 px-1">
              <span>
                {previousMonth ? (
                  <TextLink href={firmBusyDatesHref(firm.id, previousMonth)}>{t("firmPage.busy.previous")}</TextLink>
                ) : null}
              </span>
              <span>
                {nextMonth ? <TextLink href={firmBusyDatesHref(firm.id, nextMonth)}>{t("firmPage.busy.next")}</TextLink> : null}
              </span>
            </nav>
            <MonthGrid firm={writes ? firm.id : null} caption={t("firmPage.busy.calendar", { month: title })} weeks={cells(month, data)} />
            {writes ? <p className="px-1 text-13 text-muted">{t("firmPage.busy.howTo")}</p> : null}
          </Card>
          {writes ? <DayStatus /> : null}
        </section>

        <section aria-labelledby="list-title" className="flex max-w-3xl flex-col gap-3">
          <h2 id="list-title" className="text-26">
            {t("firmPage.busy.listTitle")}
          </h2>
          {data.dates.length === 0 ? <p className="text-16 text-muted">{t("firmPage.busy.none")}</p> : null}
          {data.dates.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {data.dates.map((day) => {
                const text = formatDate(day.date) ?? day.date;
                const open = day.date >= data.today;
                return (
                  <Card as="li" key={day.date} padding="sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 basis-48 flex-col">
                        <p className="text-16 font-bold">{text}</p>
                        <p className="text-14 text-muted [overflow-wrap:anywhere]">{day.note || t("firmPage.busy.noNote")}</p>
                      </div>
                      {writes && open && editing !== day.date ? (
                        <div className="flex flex-wrap items-center gap-4">
                          <TextLink
                            href={`${base}&${EDIT_STEP_PARAM}=${day.date}`}
                            label={t("firmPage.busy.noteName", { date: text })}
                          >
                            {t("firmPage.busy.note")}
                          </TextLink>
                          <FreeDayButton firm={firm.id} day={day.date} text={text} />
                        </div>
                      ) : null}
                    </div>
                    {writes && open && editing === day.date ? (
                      <NoteForm
                        firm={firm.id}
                        day={day.date}
                        title={t("firmPage.busy.noteTitle", { date: formatDayMonth(day.date) ?? text })}
                        note={day.note}
                        cancelHref={base}
                      />
                    ) : null}
                  </Card>
                );
              })}
            </ul>
          ) : null}
          {next ? (
            <p className="flex flex-wrap items-center gap-x-4 text-14 text-muted">
              <span>{t("firmPage.busy.nearest", { date: formatDate(next.date) ?? next.date })}</span>
              <TextLink href={firmBusyDatesHref(firm.id, monthOf(next.date))}>{t("firmPage.busy.nearestLink")}</TextLink>
            </p>
          ) : null}
        </section>
      </DayState>

      {writes ? (
        <section aria-labelledby="range-title" className="flex max-w-3xl flex-col gap-3">
          <h2 id="range-title" className="text-26">
            {t("firmPage.busy.range.title")}
          </h2>
          <Card>
            <RangeForm firm={firm.id} today={data.today} lastDay={data.last_day} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}
