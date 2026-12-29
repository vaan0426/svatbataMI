import type { Metadata } from "next";

import { t } from "@/i18n";
import { TasksScreen } from "@/modules/mg/tasks/TasksScreen";

// „Задачи“ на сватбата — модул MG. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.tasks"),
};

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <TasksScreen query={await searchParams} />;
}
