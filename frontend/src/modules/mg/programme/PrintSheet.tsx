import { t } from "@/i18n";
import type { ProgrammePrint, ProgrammePrintEvent, ProgrammePrintRow } from "@/lib/api/programme";
import { formatDate } from "@/lib/format";

import { isAfterMidnight, shortClock } from "./clock";
import { blockTime, blockTitle, kindLabel } from "./view";

// Самият лист: имената и датата, частите на деня и редовете им с часовете в една колона.
// Показва само каквото е в отговора на сървъра — в листа за гости той не праща кой отговаря.
// print: класовете важат само на хартия; ред не се реже между две страници, а заглавието на
// част не остава само в края на страницата.

function Row({ row, forGuests }: { row: ProgrammePrintRow; forGuests: boolean }) {
  const lead = forGuests ? null : row.lead;
  return (
    <li className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 border-t border-line py-2.5 print:break-inside-avoid print:border-black/30 print:py-2">
      <p className="text-16 font-bold tabular-nums">
        {blockTime(row)}
        {isAfterMidnight(row.planned_start) ? (
          <span className="block text-13 font-normal text-muted">{t("programme.block.afterMidnight")}</span>
        ) : null}
      </p>
      <div className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
        <p className="text-16 font-bold">{blockTitle({ title: row.title, is_surprise: row.is_surprise === true })}</p>
        {row.place_note ? <p className="text-14">{row.place_note}</p> : null}
        {lead ? (
          <p className="text-14 text-muted">
            {t("programme.block.lead", { name: lead.name })}
            {lead.phone ? (
              <>
                {" · "}
                <a className="underline print:no-underline" href={`tel:${lead.phone.replace(/\s+/g, "")}`}>
                  {lead.phone}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function Part({
  event,
  weddingDay,
  forGuests,
}: {
  event: ProgrammePrintEvent;
  weddingDay: string | null;
  forGuests: boolean;
}) {
  const when = [
    event.date && event.date !== weddingDay ? formatDate(event.date) : null,
    event.event_time ? t("programme.part.from", { time: shortClock(event.event_time) }) : null,
  ]
    .filter(Boolean)
    .join(", ");
  const where = [event.place_name, event.address].filter(Boolean).join(", ");
  return (
    <section className="flex flex-col pt-6 print:pt-4">
      <div className="flex flex-col gap-0.5 pb-2 [overflow-wrap:anywhere] print:break-inside-avoid print:break-after-avoid">
        <h2 className="text-21">{kindLabel(event)}</h2>
        {when ? <p className="text-14 font-bold">{when}</p> : null}
        {where ? <p className="text-14">{where}</p> : null}
      </div>
      {event.blocks.length > 0 ? (
        <ol>
          {event.blocks.map((row, index) => (
            <Row key={index} row={row} forGuests={forGuests} />
          ))}
        </ol>
      ) : null}
    </section>
  );
}

export function PrintSheet({ sheet }: { sheet: ProgrammePrint }) {
  const forGuests = sheet.for === "guests";
  const date = formatDate(sheet.date);
  return (
    <article className="rounded-panel border border-line bg-surface p-4 shadow-card sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="flex flex-col gap-1 text-center [overflow-wrap:anywhere]">
        <h1 className="text-26 sm:text-34">{sheet.title}</h1>
        {date ? <p className="text-18 font-bold">{date}</p> : null}
        <p className="text-14">{t(forGuests ? "programme.sheet.heading" : "programme.sheet.headingOurs")}</p>
      </header>
      {sheet.events.map((event, index) => (
        <Part key={index} event={event} weddingDay={sheet.date} forGuests={forGuests} />
      ))}
      <p className="pt-8 text-center text-12 text-muted print:pt-6">{t("brand.name")}</p>
    </article>
  );
}
