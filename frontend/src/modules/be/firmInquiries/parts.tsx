import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { FirmInquiryStatus, ReceivedInquiry } from "@/lib/api/firmInquiries";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { Badge, cx, DemoMark, Icon, Notice, PageHeader } from "@/ui";

import type { OwnFirm } from "./access";
import { statusBadges } from "./state";

// Малките общи части на двата екрана. Връзките са с prefetch={false}: в списъка са по една
// на запитване и предварителното зареждане би ударило границата на заявките в минута.

export function ScreenHead({
  back,
  backLabel,
  eyebrow,
  title,
  lead,
  demo,
  children,
}: {
  back: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  lead?: string;
  /** Пробният профил гледа примерна фирма — тя носи знака си. */
  demo?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Link href={back} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
        <Icon name="back" className="size-[18px]" />
        {backLabel}
      </Link>
      <PageHeader eyebrow={eyebrow} title={title} lead={lead} className="pt-0 pb-0 sm:pt-0 sm:pb-0 [overflow-wrap:anywhere]">
        {demo ? (
          <div>
            <DemoMark />
          </div>
        ) : null}
        {children}
      </PageHeader>
    </div>
  );
}

/**
 * Фирма, която двойките не виждат: защо сега не може да отговаря. За непотвърдения имейл и
 * за пробния профил бележка слага рамката след вход — тук не се повтаря.
 */
export function NotVisibleNote({ own }: { own: OwnFirm }) {
  if (own.visible) return null;
  return (
    <Notice tone="warning" title={t("firmInquiries.notVisible.title")}>
      {t(`firmInquiries.notVisible.${own.firm.status}`)}
    </Notice>
  );
}

export function StatusBadges({
  status,
  coupleWrote,
  dealCancelled,
  dealReplaced,
}: {
  status: FirmInquiryStatus;
  coupleWrote?: boolean;
  dealCancelled?: boolean;
  dealReplaced?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {statusBadges(status, coupleWrote, dealCancelled, dealReplaced).map((badge) => (
        <Badge key={badge.text} tone={badge.tone}>
          {badge.text}
        </Badge>
      ))}
    </div>
  );
}

export function Fact({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cx("min-w-0 rounded-control bg-tint px-4 py-2", className)}>
      <dt className="text-13 font-bold text-muted">{label}</dt>
      <dd className="text-16 font-bold [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

/** Кога е пристигнало и какво е посочила двойката — точно колкото дава сървърът. */
export function InquiryFacts({
  inquiry,
  received,
  withDate = true,
}: {
  inquiry: ReceivedInquiry;
  received: string;
  /** В списъка датата на сватбата вече е заглавието на картата. */
  withDate?: boolean;
}) {
  const none = t("firmInquiries.facts.notGiven");
  return (
    <dl className={cx("grid grid-cols-2 gap-2", withDate ? "lg:grid-cols-4" : "sm:grid-cols-3")}>
      <Fact
        label={t("firmInquiries.facts.received")}
        value={formatDateTime(received) ?? none}
        className={withDate ? undefined : "col-span-2 sm:col-span-1"}
      />
      {withDate ? <Fact label={t("firmInquiries.facts.date")} value={formatDate(inquiry.event_date) ?? none} /> : null}
      <Fact label={t("firmInquiries.facts.town")} value={inquiry.city?.name ?? none} />
      <Fact
        label={t("firmInquiries.facts.guests")}
        value={inquiry.guests_count === null ? none : formatNumber(inquiry.guests_count)}
      />
    </dl>
  );
}
