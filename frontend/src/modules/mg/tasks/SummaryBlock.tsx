import Link from "next/link";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getTaskSummary } from "@/lib/api";
import type { TaskSummary } from "@/lib/api/tasks";
import { categoryLabel } from "@/lib/categories";
import { routes, TASKS_PATH } from "@/lib/routes";
import { Card, cx, ErrorState, KindIcon } from "@/ui";

import { viewHref, type ShowFilter } from "./view";

// „Нищо не е забравено“ на „Моята сватба“: само числата и състоянията, които дава сървърът
// (GET …/home/) за задачите, които този човек вижда. Нищо не се смята на сайта.

const show = (filter: ShowFilter) => viewHref({ show: filter, list: "all", page: 1 });

function Tile({ value, label, href, alert = false }: { value: number; label: string; href?: string; alert?: boolean }) {
  const content = (
    <>
      <span className={cx("font-display text-26 font-bold", alert && value > 0 && "text-error")}>{value}</span>
      <span className={cx("text-14 font-bold", href && "underline")}>{label}</span>
    </>
  );
  const shape = "flex h-full min-h-20 flex-col gap-0.5 rounded-control px-3 py-2.5";
  return (
    <li>
      {href ? (
        <Link href={href} prefetch={false} className={cx(shape, "motion-nudge border border-line-strong bg-surface text-ink no-underline hover:bg-tint")}>
          {content}
        </Link>
      ) : (
        // Без рамка и без подложка: не прилича на бутон, защото не води никъде.
        <div className={shape}>{content}</div>
      )}
    </li>
  );
}

function Numbers({ summary }: { summary: TaskSummary }) {
  return (
    <>
      <p className="text-18 font-bold">{t("tasks.summary.done", { done: summary.done, total: summary.total })}</p>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile value={summary.overdue} label={t("tasks.summary.overdue")} href={show("overdue")} alert />
        <Tile value={summary.this_week} label={t("tasks.summary.week")} href={show("week")} />
        <Tile value={summary.done} label={t("tasks.summary.doneTile")} href={show("done")} />
        <Tile value={summary.without_person} label={t("tasks.summary.noPerson")} />
      </ul>
      {summary.without_person > 0 ? <p className="text-13 text-muted">{t("tasks.summary.noPersonNote")}</p> : null}
    </>
  );
}

function Kinds({ kinds }: { kinds: TaskSummary["kinds"] }) {
  if (kinds.length === 0) return null;
  return (
    <>
      <h3 className="text-18 font-bold">{t("tasks.summary.kindsTitle")}</h3>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {kinds.map((kind) => (
          <li key={kind.category} className="flex items-center gap-3">
            <KindIcon kind={kind.category} />
            <p className="min-w-0 text-14">
              <span className="block font-bold">{categoryLabel(kind.category)}</span>
              <span className={kind.status === "done" ? "font-semibold text-success" : "text-muted"}>
                {t(`tasks.summary.states.${kind.status}`)}
                {kind.total > 1 ? ` \u00b7 ${t("tasks.summary.kindTasks", { done: kind.done, total: kind.total })}` : null}
              </span>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

export async function SummaryBlock({ token, wedding }: { token: string; wedding: number }) {
  const result = await getTaskSummary(token, wedding);
  return (
    <section aria-labelledby="summary-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="summary-title" className="text-26">
          {t("tasks.summary.title")}
        </h2>
        <p className="text-14 text-muted">{t("tasks.summary.lead")}</p>
      </div>
      {result.ok ? (
        <Card>
          {result.data.total === 0 && result.data.kinds.length === 0 ? (
            <p className="text-16">{t("tasks.summary.emptyText")}</p>
          ) : (
            <>
              <Numbers summary={result.data} />
              <Kinds kinds={result.data.kinds} />
            </>
          )}
          <Link href={TASKS_PATH} prefetch={false} className="inline-flex min-h-11 items-center self-start font-bold underline">
            {t("tasks.summary.open")}
          </Link>
        </Card>
      ) : (
        <ErrorState title={t("tasks.summary.failed")} retryHref={routes.myWedding}>
          {errorMessage(result, "wedding")}
        </ErrorState>
      )}
    </section>
  );
}
