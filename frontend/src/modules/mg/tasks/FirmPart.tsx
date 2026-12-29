import Link from "next/link";

import { t } from "@/i18n";
import type { BudgetLine, OutsideFirm, Task } from "@/lib/api/tasks";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { firmHref, inquiryHref, searchHref } from "@/lib/routes";
import { DemoMark } from "@/ui";

import { withCarried } from "../../be/inquiries/searchHrefs";

import { loadedPrice } from "./money";
import type { FirmData, FirmName } from "./firmData";
import { viewHref, type TaskView } from "./view";

// Фирмата в реда на задачата: избраната (с уговорените суми) и стъпките „Потърсете фирма“,
// „Избрахме тази“ и „Впиши фирма“. Стъпките са само на двамата; записващите — само когато
// могат да пишат. Помощникът вижда избраната фирма, без суми и без стъпки.

const STEP_LINK = "inline-flex min-h-11 items-center px-1 font-bold underline";

function TypedFirm({ firm }: { firm: OutsideFirm }) {
  const site = /^https?:\/\//i.test(firm.website) ? firm.website : null;
  return (
    <>
      <p>
        <span className="font-bold">{t("tasks.firm.typed")}</span> {firm.name}
        {firm.city ? <span className="text-muted">{` \u00b7 ${firm.city}`}</span> : null}
      </p>
      {firm.phone || site ? (
        <p className="flex flex-wrap items-center gap-x-4">
          {firm.phone ? (
            <span>
              {t("tasks.firm.phone")} <span className="whitespace-nowrap font-semibold">{firm.phone}</span>
            </span>
          ) : null}
          {site ? (
            <a href={site} target="_blank" rel="noopener noreferrer nofollow" className={STEP_LINK}>
              {t("tasks.firm.website")}
            </a>
          ) : null}
        </p>
      ) : null}
      {firm.note ? <p className="whitespace-pre-line text-muted">{firm.note}</p> : null}
    </>
  );
}

function PlatformFirm({ id, firm }: { id: number; firm: FirmName | null | undefined }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2">
      <span className="font-bold">{t("tasks.firm.chosen")}</span>
      {firm ? (
        <Link href={firmHref(id)} prefetch={false} className={STEP_LINK}>
          {firm.name}
        </Link>
      ) : (
        <span>{t(firm === null ? "tasks.firm.gone" : "tasks.firm.unloaded")}</span>
      )}
      {firm?.isDemo ? <DemoMark /> : null}
    </p>
  );
}

function Amounts({ line, currency }: { line: BudgetLine; currency: string }) {
  const agreed = loadedPrice(line.agreed);
  const paid = loadedPrice(line.paid);
  const due = formatDate(line.due_date);
  if (!agreed && !paid && !due) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {agreed ? (
        <div className="flex gap-1.5">
          <dt className="text-muted">{t("tasks.firm.agreed")}</dt>
          <dd className="font-bold">{formatMoney(agreed, currency)}</dd>
        </div>
      ) : null}
      {paid ? (
        <div className="flex gap-1.5">
          <dt className="text-muted">{t("tasks.firm.paid")}</dt>
          <dd className="font-bold">{formatMoney(paid, currency)}</dd>
        </div>
      ) : null}
      {due ? (
        <div className="flex gap-1.5">
          <dt className="text-muted">{t("tasks.firm.due")}</dt>
          <dd className="font-bold">{due}</dd>
        </div>
      ) : null}
    </dl>
  );
}

export function FirmPart({
  task,
  view,
  data,
  isCouple,
  canWrite,
}: {
  task: Task;
  view: TaskView;
  data: FirmData;
  isCouple: boolean;
  canWrite: boolean;
}) {
  const typed = task.outside_firm ?? null;
  const business = task.business ?? null;
  const chosen = typed !== null || business !== null;
  const line = data.costs?.byTask.get(task.id);
  // Стъпки има само задача с вид фирма; „не ни трябва“ не търси фирма.
  const steps = isCouple && task.category !== "" && task.status !== "skipped";
  const search = steps && !chosen ? (task.search ?? null) : null;
  const write = steps && canWrite;
  const closedKind = write && !chosen && task.search_unavailable === "kind_closed";
  const named = { name: task.title };
  // Who may write on tasks (the two of the couple) may send inquiries: the search carries the task.
  const find = search ? searchHref({ category: search.category, city: search.city }) : null;

  const sent = isCouple ? (data.inquiries.get(task.id) ?? []) : [];

  if (!chosen && !line && !search && !write && sent.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-14 [overflow-wrap:anywhere]">
      {chosen || line ? (
        <div className="flex flex-col gap-1 rounded-control bg-tint px-3 py-2.5">
          {typed ? <TypedFirm firm={typed} /> : business !== null ? <PlatformFirm id={business} firm={data.names.get(business)} /> : null}
          {line && data.costs ? <Amounts line={line} currency={data.costs.currency} /> : null}
        </div>
      ) : null}
      {sent.length > 0 ? (
        <ul className="flex flex-wrap gap-x-4">
          {sent.map((inquiry) => {
            const date = formatDateTime(inquiry.created_at) ?? "";
            return (
              <li key={inquiry.id}>
                <Link
                  href={inquiryHref(inquiry.id)}
                  prefetch={false}
                  className={STEP_LINK}
                  aria-label={t("tasks.firm.sentName", { date, name: task.title })}
                >
                  {t("tasks.firm.sent", { date })}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      {closedKind ? <p className="text-muted">{t("tasks.firm.closedKind")}</p> : null}
      {find || write ? (
        <div className="flex flex-wrap items-center gap-x-4">
          {find ? (
            <Link
              href={write ? withCarried(find, { choice: "", task: task.id }) : find}
              prefetch={false}
              className={STEP_LINK}
              aria-label={t(!write ? "tasks.firm.findName" : sent.length > 0 ? "tasks.firm.askMoreName" : "tasks.firm.askName", named)}
            >
              {t(!write ? "tasks.firm.find" : sent.length > 0 ? "tasks.firm.askMore" : "tasks.firm.ask")}
            </Link>
          ) : null}
          {write && !chosen ? (
            <>
              {task.search ? (
                <Link
                  href={viewHref(view, { choose: task.id })}
                  prefetch={false}
                  className={STEP_LINK}
                  aria-label={t("tasks.firm.chooseName", named)}
                >
                  {t("tasks.firm.choose")}
                </Link>
              ) : null}
              <Link
                href={viewHref(view, { typeIn: task.id })}
                prefetch={false}
                className={STEP_LINK}
                aria-label={t("tasks.firm.typeInName", named)}
              >
                {t("tasks.firm.typeIn")}
              </Link>
            </>
          ) : null}
          {write && chosen ? (
            <Link
              href={
                typed !== null || business === null
                  ? viewHref(view, { typeIn: task.id })
                  : viewHref(view, { choose: task.id, firm: business })
              }
              prefetch={false}
              className={STEP_LINK}
              aria-label={t("tasks.firm.changeName", named)}
            >
              {t("tasks.firm.change")}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
