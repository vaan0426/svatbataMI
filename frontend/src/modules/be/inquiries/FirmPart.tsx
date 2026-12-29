import Link from "next/link";

import { t } from "@/i18n";
import type { InquiryRecipient } from "@/lib/api/inquiries";
import { formatDateAndTime } from "@/lib/format";
import { firmHref, inquiryLastMessageId, inquiryPartId, inquiryRefreshHref } from "@/lib/routes";
import { Card, cx, DemoMark, Notice } from "@/ui";

import type { DealLink } from "./dealLinks";
import type { FirmFacts } from "./firms";
import { MessageForm } from "./MessageForm";
import { OfferSummary } from "./OfferSummary";
import { RecipientState } from "./RecipientState";
import { SentNote } from "./SentNote";

// Частта за една фирма в страницата на запитването: коя е, докъде сме, офертите ѝ, разговорът
// (най-новото най-долу) и формата точно под него. Нищо тук не идва от друга фирма.

export function FirmPart({
  wedding,
  inquiry,
  recipient,
  facts,
  canWrite,
  justSent,
  refreshed,
  deal,
}: {
  wedding: number;
  inquiry: number;
  recipient: InquiryRecipient;
  /** undefined — сървърът не отговори за тази фирма. */
  facts: FirmFacts | undefined;
  canWrite: boolean;
  /** Току-що е изпратена реплика до тази фирма. */
  justSent: boolean;
  refreshed: boolean;
  deal?: DealLink;
}) {
  const { id, business, messages } = recipient;
  const gone = facts?.shown === false;
  const sample = facts?.shown === true && facts.isDemo;
  // Отговор се чака само от истинска, още показвана фирма, която не е отговорила нищо.
  const waiting = facts?.shown === true && !sample && (recipient.status === "new" || recipient.status === "seen");
  // Покана за писане — само при форма отдолу и фирма, която може да отговаря на сайта.
  const invite = canWrite && !gone && !sample;
  const emptyNext = waiting
    ? t(invite ? "inquiries.talk.emptyWaitOrWrite" : "inquiries.talk.emptyWait")
    : invite
      ? t("inquiries.talk.emptyWrite")
      : null;
  const last = messages.at(-1);
  const anchor = last ? inquiryLastMessageId(id) : inquiryPartId(id);
  const title = `firm-${id}`;
  // „Опреснете“ долу е нарочно обикновена връзка (не Link): презарежда страницата от сървъра.

  return (
    <section id={inquiryPartId(id)} aria-labelledby={title} className="scroll-mt-4">
      <Card className="gap-5">
        <div className="flex flex-col gap-2">
          <h2 id={title} className="text-21 [overflow-wrap:anywhere] sm:text-26">
            {gone ? (
              business.name
            ) : (
              <Link href={firmHref(business.id)} prefetch={false} className="inline-flex min-h-11 items-center underline">
                {business.name}
              </Link>
            )}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <RecipientState status={recipient.status} gone={gone} />
            {facts?.shown ? <span className="text-14 text-muted">{facts.city}</span> : null}
            {sample ? <DemoMark /> : null}
          </div>
        </div>

        {gone ? <Notice tone="warning">{t("inquiries.detail.notShown")}</Notice> : null}
        {sample ? <p className="text-14 text-muted">{t("inquiries.detail.sample")}</p> : null}
        {recipient.status === "declined" ? <p className="text-14 font-semibold">{t("inquiries.detail.declined")}</p> : null}

        <OfferSummary
          offers={recipient.offers}
          id={`offers-${id}`}
          gone={gone}
          canAnswer={canWrite}
          inquiry={inquiry}
          name={business.name}
          deal={deal}
        />

        <section aria-labelledby={`talk-${id}`} className="flex flex-col gap-3">
          <h3 id={`talk-${id}`} className="text-18 font-bold">
            {t("inquiries.talk.title")}
            <span className="sr-only"> — {business.name}</span>
          </h3>
          {messages.length === 0 ? (
            <p className="text-14 text-muted">
              {t("inquiries.talk.empty")}
              {emptyNext ? ` ${emptyNext}` : null}
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
              {messages.map((message) => (
                <li
                  key={message.id}
                  id={message === last ? inquiryLastMessageId(id) : undefined}
                  className={cx(
                    "flex scroll-mt-24 flex-col gap-1 rounded-control border border-line px-4 py-3",
                    message.side === "couple" ? "ml-6 bg-tint sm:ml-20" : "mr-6 bg-surface sm:mr-20",
                  )}
                >
                  <p className="text-13 text-muted [overflow-wrap:anywhere]">
                    <span className="font-bold">
                      {message.side === "couple" ? t("inquiries.talk.you") : business.name}
                    </span>
                    {" · "}
                    <time dateTime={message.created_at}>{formatDateAndTime(message.created_at)}</time>
                  </p>
                  <p className="whitespace-pre-line text-16 [overflow-wrap:anywhere]">{message.text}</p>
                </li>
              ))}
            </ol>
          )}
          {justSent ? (
            <SentNote key={`sent-${last?.id}`}>
              {t(sample ? "inquiries.talk.sentSample" : "inquiries.talk.sent")}
            </SentNote>
          ) : null}
          {canWrite ? (
            // Нова реплика — нова, празна форма.
            <MessageForm
              key={`form-${last?.id ?? 0}`}
              wedding={wedding}
              inquiry={inquiry}
              recipient={id}
              name={business.name}
            />
          ) : null}
          <p className="flex flex-wrap items-center gap-x-3 text-13 text-muted">
            {t("inquiries.detail.refreshHint")}
            <a
              href={inquiryRefreshHref(inquiry, anchor, refreshed)}
              aria-label={`${t("inquiries.detail.refresh")} — ${business.name}`}
              className="inline-flex min-h-11 items-center text-14 font-bold underline"
            >
              {t("inquiries.detail.refresh")}
            </a>
          </p>
        </section>
      </Card>
    </section>
  );
}
