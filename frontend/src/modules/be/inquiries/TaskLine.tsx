import Link from "next/link";

import { t } from "@/i18n";
import type { InquirySummary } from "@/lib/api/inquiries";
import { taskHref } from "@/lib/routes";

// The task an inquiry was sent from. The server gives an inquiry only to a person who sees its
// task, so the name reveals nothing new.

export function TaskLine({ inquiry }: { inquiry: Pick<InquirySummary, "task" | "task_title"> }) {
  if (!inquiry.task || !inquiry.task_title) return null;
  return (
    <p className="text-14 [overflow-wrap:anywhere]">
      {t("inquiries.task.from")}{" "}
      <Link
        href={taskHref(inquiry.task)}
        prefetch={false}
        className="inline-flex min-h-11 items-center font-bold underline"
      >
        {t("inquiries.task.name", { title: inquiry.task_title })}
      </Link>
    </p>
  );
}
