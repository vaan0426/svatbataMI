import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { DealInstalment, DealMark, DealSide } from "@/lib/api/deals";
import { Badge, Card } from "@/ui";

import { Facts } from "./parts";
import { day, kindLabel, markWords, money } from "./wording";

// Вноските и отметките под тях. Кой какво може да направи, решава екранът: подава действията
// като функции (на двойката — в couple/, на фирмата — в нейния екран).

export function MarkRow({
  mark,
  viewer,
  closed,
  otherGone,
  action,
}: {
  mark: DealMark;
  viewer: DealSide;
  closed?: boolean;
  otherGone?: boolean;
  action?: ReactNode;
}) {
  const words = markWords(mark, viewer, closed, otherGone);
  return (
    <li className="flex flex-col gap-1.5 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-18 font-bold">{money(mark.amount, mark.currency)}</p>
        <Badge tone={mark.state === "both_sides" ? "success" : "warning"}>{words.state}</Badge>
      </div>
      <p className="text-14">{t("deals.mark.movedOn", { date: day(mark.moved_on) })}</p>
      {mark.note ? <p className="text-14 [overflow-wrap:anywhere]">{t("deals.mark.note", { note: mark.note })}</p> : null}
      {words.history.map((line) => (
        <p key={line} className="text-13 text-muted">
          {line}
        </p>
      ))}
      {action ? <div className="pt-1">{action}</div> : null}
    </li>
  );
}

export function InstalmentCards({
  instalments,
  viewer,
  closed,
  otherGone,
  instalmentAction,
  markAction,
}: {
  instalments: DealInstalment[];
  viewer: DealSide;
  /** Сделката е отменена. */
  closed?: boolean;
  /** Не се знае дали другата страна още е тук. */
  otherGone?: boolean;
  instalmentAction?: (instalment: DealInstalment) => ReactNode;
  markAction?: (instalment: DealInstalment, mark: DealMark) => ReactNode;
}) {
  if (instalments.length === 0) return <p className="text-14 text-muted">{t("deals.instalments.empty")}</p>;
  return (
    <ul className="grid items-start gap-4 lg:grid-cols-2">
      {instalments.map((instalment) => {
        const action = instalmentAction?.(instalment);
        const sum = (value: string) => money(value, instalment.currency);
        return (
          <Card as="li" key={instalment.id}>
            <h3 className="text-21 font-bold">{kindLabel(instalment.kind)}</h3>
            <Facts
              className="grid-cols-2"
              rows={[
                [t("deals.instalments.amount"), sum(instalment.amount)],
                [t("deals.instalments.due"), instalment.due_date ? day(instalment.due_date) : t("deals.instalments.noDue")],
                [t("deals.instalments.one"), sum(instalment.marked_by_one)],
                [t("deals.instalments.both"), sum(instalment.marked_by_both)],
                [t("deals.instalments.left"), sum(instalment.left)],
              ]}
            />
            {action ? <div>{action}</div> : null}
            <h4 className="pt-1 text-14 font-bold text-muted">{t("deals.instalments.marksTitle")}</h4>
            {instalment.marks.length === 0 ? (
              <p className="text-14 text-muted">{t("deals.instalments.noMarks")}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {instalment.marks.map((mark) => (
                  <MarkRow
                    key={mark.id}
                    mark={mark}
                    viewer={viewer}
                    closed={closed}
                    otherGone={otherGone}
                    action={markAction?.(instalment, mark)}
                  />
                ))}
              </ul>
            )}
          </Card>
        );
      })}
    </ul>
  );
}
