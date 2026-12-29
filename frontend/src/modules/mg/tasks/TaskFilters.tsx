import Link from "next/link";

import { t, type MessageKey } from "@/i18n";
import { chipClasses } from "@/ui";

import { viewHref, type ListFilter, type ShowFilter, type TaskView } from "./view";

// Филтрите са връзки с параметри в адреса: работят без JavaScript и „Назад“ ги помни.
// prefetch={false}: иначе всяка връзка тегли предварително целия списък.

const SHOW: Array<[ShowFilter, MessageKey]> = [
  ["all", "tasks.filters.all"],
  ["week", "tasks.filters.week"],
  ["overdue", "tasks.filters.overdue"],
  ["done", "tasks.filters.done"],
];

const LISTS: Array<[ListFilter, MessageKey]> = [
  ["all", "tasks.filters.anyList"],
  ["both", "tasks.filters.both"],
  ["bride", "tasks.filters.bride"],
  ["groom", "tasks.filters.groom"],
];

function Row<K extends string>({
  label,
  options,
  selected,
  hrefFor,
}: {
  label: string;
  options: ReadonlyArray<[K, MessageKey]>;
  selected: K;
  hrefFor: (value: K) => string;
}) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
      <p className="shrink-0 text-13 font-bold text-muted sm:w-24">{label}</p>
      <ul className="flex flex-wrap gap-2">
        {options.map(([value, text]) => (
          <li key={value}>
            <Link
              href={hrefFor(value)}
              prefetch={false}
              aria-current={value === selected ? "true" : undefined}
              className={chipClasses(value === selected)}
            >
              {t(text)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TaskFilters({ view }: { view: TaskView }) {
  return (
    <nav aria-label={t("tasks.filters.label")} className="flex flex-col gap-3">
      <Row
        label={t("tasks.filters.showLabel")}
        options={SHOW}
        selected={view.show}
        hrefFor={(show) => viewHref({ ...view, show, page: 1 })}
      />
      <Row
        label={t("tasks.filters.listLabel")}
        options={LISTS}
        selected={view.list}
        hrefFor={(list) => viewHref({ ...view, list, page: 1 })}
      />
    </nav>
  );
}
