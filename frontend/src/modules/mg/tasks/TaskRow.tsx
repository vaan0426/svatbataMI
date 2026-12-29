import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { ORIGIN_COUPLE, type Task, type TaskStatus } from "@/lib/api/tasks";
import { categoryLabel } from "@/lib/categories";
import { formatDate } from "@/lib/format";
import { taskTitleId } from "@/lib/routes";
import { Badge, Card, Icon, KindIcon, cx, type BadgeTone } from "@/ui";

import { TaskStateButton } from "./TaskStateButton";
import { isClosed, isOverdue, viewFields, viewHref, type TaskView } from "./view";

// Един ред от списъка: заглавие, състояние, срок, чий списък, вид фирма, „скрита“ и действията.
// Своя задача се променя и трие; готовият ред (от набор или модул) не се трие, а се пропуска.

const STATUS_TONES: Record<TaskStatus, BadgeTone> = {
  todo: "outline",
  doing: "tint",
  waiting: "warning",
  done: "success",
  skipped: "tint",
};

const ROW_LINK = "inline-flex min-h-11 items-center px-1 font-bold underline";

function dueText(task: Task): string {
  const date = formatDate(task.due_date);
  if (!date) return t("tasks.row.noDue");
  return t(task.date_is_approximate ? "tasks.row.dueAround" : "tasks.row.due", { date });
}

export function TaskRow({
  task,
  wedding,
  view,
  canWrite,
  plan,
  firm,
}: {
  task: Task;
  wedding: number;
  view: TaskView;
  canWrite: boolean;
  /** Ред в „Моят план“: ключът „само аз / двамата“. Списъкът и „скрита“ тогава не се повтарят. */
  plan?: ReactNode;
  /** Фирмата на задачата и стъпките към нея (FirmPart). */
  firm?: ReactNode;
}) {
  const titleId = taskTitleId(task.id);
  const own = task.origin === ORIGIN_COUPLE;
  const closed = isClosed(task.status);
  const fields = viewFields(view);
  const state = { wedding, task: task.id, view: fields, describedBy: titleId };

  return (
    <Card as="li" padding="sm">
      <div className="flex min-w-0 flex-col gap-2">
        <h3 id={titleId} className={cx("text-18 font-bold [overflow-wrap:anywhere]", closed && "text-muted")}>
          {task.title}
        </h3>
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONES[task.status] ?? "tint"}>{t(`tasks.status.${task.status}`)}</Badge>
          {isOverdue(task) ? <Badge tone="error">{t("tasks.row.overdue")}</Badge> : null}
          {!plan && task.is_private && task.track !== "both" ? (
            <Badge tone="outline">
              <Icon name="lock" className="size-4" />
              {t(task.track === "bride" ? "tasks.row.hiddenFromGroom" : "tasks.row.hiddenFromBride")}
            </Badge>
          ) : null}
        </p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-14">
          <span className="font-semibold">{dueText(task)}</span>
          {plan ? null : <span className="text-muted">{t(`tasks.row.list.${task.track}`)}</span>}
          {task.category ? (
            <span className="inline-flex items-center gap-1.5 text-muted">
              <KindIcon kind={task.category} size="xs" />
              {categoryLabel(task.category)}
            </span>
          ) : null}
        </p>
        {task.notes ? <p className="whitespace-pre-line text-14 text-muted [overflow-wrap:anywhere]">{task.notes}</p> : null}
      </div>
      {firm}
      {plan}
      {canWrite ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {closed ? (
            <TaskStateButton {...state} status="todo" variant="quiet" label={t("tasks.actions.reopen")} />
          ) : (
            <TaskStateButton {...state} status="done" variant="quiet" label={t("tasks.actions.done")} />
          )}
          {!own && !closed ? (
            <TaskStateButton {...state} status="skipped" variant="link" label={t("tasks.actions.skip")} />
          ) : null}
          {own ? (
            <div className="ml-auto flex gap-4">
              <Link
                href={viewHref(view, { edit: task.id })}
                prefetch={false}
                className={ROW_LINK}
                aria-label={t("tasks.actions.editName", { name: task.title })}
              >
                {t("tasks.actions.edit")}
              </Link>
              <Link
                href={viewHref(view, { remove: task.id })}
                prefetch={false}
                className={cx(ROW_LINK, "text-error hover:text-error")}
                aria-label={t("tasks.actions.removeName", { name: task.title })}
              >
                {t("tasks.actions.remove")}
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
