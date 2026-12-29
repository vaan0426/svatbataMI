import Link from "next/link";

import { t } from "@/i18n";
import type { ProgrammeBlock, ProgrammeEvent } from "@/lib/api/programme";
import { formatDate } from "@/lib/format";
import { Badge, ButtonLink, Card, Icon, IconPad } from "@/ui";

import { isAfterMidnight, shortClock } from "./clock";
import { MoveButtons } from "./MoveButtons";
import { addBlockHref, editBlockHref, editPartHref, removeBlockHref, removePartHref } from "./steps";
import { blockTime, blockTitle, hasSurprise, kindLabel, neighbours, overlapText, quoted } from "./view";

// Една част от деня с редовете ѝ. Всички връзки са с prefetch={false}: по няколко на ред,
// иначе една страница би стигнала границата на заявките в минута.

const rowLink = "inline-flex min-h-11 items-center px-1 font-bold underline";

function BlockRow({
  wedding,
  event,
  block,
  canWrite,
}: {
  wedding: number;
  event: ProgrammeEvent;
  block: ProgrammeBlock;
  canWrite: boolean;
}) {
  const title = blockTitle(block);
  const name = quoted(title);
  const overlap = overlapText(event, block);
  const near = neighbours(event, block.id);
  // Скрит от някого ред не влиза в листа за гости, дори да е отбелязан.
  const inGuestSheet = Boolean(block.for_guests) && !block.hidden_from;
  return (
    <li
      className={`flex flex-col gap-2 rounded-control border border-line p-3 sm:flex-row sm:gap-4 sm:p-4 ${block.is_surprise ? "bg-lilac" : "bg-surface"}`}
    >
      <p className="shrink-0 text-18 font-bold tabular-nums sm:w-32">
        {blockTime(block)}
        {isAfterMidnight(block.planned_start) ? (
          <span className="ml-2 text-13 font-semibold text-muted sm:ml-0 sm:block">{t("programme.block.afterMidnight")}</span>
        ) : null}
      </p>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="font-sans text-18 font-bold [overflow-wrap:anywhere]">{title}</h3>
        {block.is_surprise ? (
          <p className="text-14 text-muted">{t(canWrite ? "programme.block.surpriseNote" : "programme.block.surpriseLooking")}</p>
        ) : null}
        {block.place_note ? <p className="text-14 [overflow-wrap:anywhere]">{block.place_note}</p> : null}
        {block.lead ? (
          <p className="text-14 text-muted [overflow-wrap:anywhere]">
            {t("programme.block.lead", { name: block.lead.name })}
            {block.lead.phone ? (
              <a className="ml-2 inline-flex min-h-11 items-center underline" href={`tel:${block.lead.phone.replace(/\s+/g, "")}`}>
                {t("programme.block.phone", { phone: block.lead.phone })}
              </a>
            ) : null}
          </p>
        ) : null}
        {block.is_fixed_time || inGuestSheet ? (
          <div className="flex flex-wrap gap-2">
            {block.is_fixed_time ? (
              <Badge tone="outline">
                <Icon name="lock" className="size-4" />
                {t("programme.block.fixed")}
              </Badge>
            ) : null}
            {inGuestSheet ? <Badge tone="tint">{t("programme.block.guestsBadge")}</Badge> : null}
          </div>
        ) : null}
        {block.hidden_from ? (
          <p className="rounded-control bg-lilac px-3 py-2 text-14">
            {t(block.hidden_from === "bride" ? "programme.block.hiddenBride" : "programme.block.hiddenGroom")}
          </p>
        ) : null}
        {overlap ? (
          <p className="flex items-start gap-2 rounded-control bg-warning-bg px-3 py-2 text-14 font-semibold text-warning [overflow-wrap:anywhere]">
            <Icon name="warning" className="size-5" />
            <span className="min-w-0">{overlap}</span>
          </p>
        ) : null}
        {canWrite && !block.is_surprise ? (
          <>
            {block.is_fixed_time ? <p className="text-14 text-muted">{t("programme.block.fixedNote")}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              {block.is_fixed_time ? null : (
                <MoveButtons
                  wedding={wedding}
                  block={block.id}
                  name={name}
                  earlier={near.earlier !== null}
                  later={near.later !== null}
                />
              )}
              <span className="flex gap-3">
                <Link href={editBlockHref(block.id)} prefetch={false} className={rowLink} aria-label={t("programme.block.editName", { name })}>
                  {t("programme.block.edit")}
                </Link>
                <Link href={removeBlockHref(block.id)} prefetch={false} className={`${rowLink} text-error`} aria-label={t("programme.block.removeName", { name })}>
                  {t("programme.block.remove")}
                </Link>
              </span>
            </div>
          </>
        ) : null}
      </div>
    </li>
  );
}

export function PartCard({
  wedding,
  weddingDay,
  event,
  canWrite,
}: {
  wedding: number;
  /** Денят на сватбата, ако се знае точно — частта в него не го повтаря. */
  weddingDay: string | null;
  event: ProgrammeEvent;
  canWrite: boolean;
}) {
  const label = kindLabel(event);
  const name = quoted(label);
  const titleId = `part-${event.id}`;
  const when = [
    event.date && event.date !== weddingDay ? formatDate(event.date) : null,
    event.event_time ? t("programme.part.from", { time: shortClock(event.event_time) }) : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <li>
      <Card as="section" className="gap-4">
        <div className="flex items-start gap-3">
          <IconPad name="clock" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 id={titleId} className="text-21 [overflow-wrap:anywhere]">
              {label}
            </h2>
            {when ? <p className="text-16 font-bold">{when}</p> : null}
            {event.place_name ? <p className="text-16 [overflow-wrap:anywhere]">{event.place_name}</p> : null}
            {event.address ? (
              <p className="text-14 text-muted [overflow-wrap:anywhere]">{t("programme.part.address", { address: event.address })}</p>
            ) : null}
          </div>
        </div>

        {event.blocks.length === 0 ? (
          <p className="text-14 text-muted">{t("programme.part.noBlocks")}</p>
        ) : (
          <ol aria-labelledby={titleId} className="flex flex-col gap-3">
            {event.blocks.map((block) => (
              <BlockRow key={block.id} wedding={wedding} event={event} block={block} canWrite={canWrite} />
            ))}
          </ol>
        )}

        {canWrite ? (
          <div className="flex flex-col gap-2 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-3">
              <ButtonLink href={addBlockHref(event.id)} prefetch={false} variant="quiet" aria-label={t("programme.part.addBlockName", { name })}>
                {t("programme.part.addBlock")}
              </ButtonLink>
              <span className="flex flex-wrap gap-x-3">
                <Link href={editPartHref(event.id)} prefetch={false} className={rowLink} aria-label={t("programme.part.editName", { name })}>
                  {t("programme.part.edit")}
                </Link>
                {hasSurprise(event) ? null : (
                  <Link href={removePartHref(event.id)} prefetch={false} className={`${rowLink} text-error`} aria-label={t("programme.part.removeName", { name })}>
                    {t("programme.part.remove")}
                  </Link>
                )}
              </span>
            </div>
            {hasSurprise(event) ? <p className="text-14 text-muted">{t("programme.part.hasSurprise")}</p> : null}
          </div>
        ) : null}
      </Card>
    </li>
  );
}
