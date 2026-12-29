import Link from "next/link";

import { t } from "@/i18n";
import type { InquirySummary } from "@/lib/api/inquiries";
import { taskHref } from "@/lib/routes";

// The task an inquiry was sent from. The server gives an inquiry only to a person who sees its
// task, so the name reveals nothing new. The name is a link only when „Задачи“ opens the same
// wedding (access.ts, opensInTasks).

export function TaskLine({
  inquiry,
  linked,
}: {
  inquiry: Pick<InquirySummary, "task" | "task_title">;
  linked: boolean;
}) {
  if (!inquiry.task || !inquiry.task_title) return null;
  const name = t("inquiries.task.name", { title: inquiry.task_title });
  return (
    <p className="text-14 [overflow-wrap:anywhere]">
      {t("inquiries.task.from")}{" "}
      {linked ? (
        <Link
          href={taskHref(inquiry.task)}
          prefetch={false}
          className="inline-flex min-h-11 items-center font-bold underline"
        >
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
    </p>
  );
}
