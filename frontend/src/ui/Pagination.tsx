import Link from "next/link";

import { t } from "@/i18n";

import { buttonClasses } from "./Button";
import { cx } from "./cx";
import { Icon } from "./Icon";

// Страници с връзки (без JavaScript): ‹ Предишна · 1 … 4 5 6 … 12 · Следваща ›.
// hrefFor(page) дава адреса на страницата, например (p) => searchHref({ ...filters, page: p }).

export const PAGE_SIZE = 20;

/** Колко страници са нужни за count резултата при 20 на страница. */
export function pageCount(count: number, pageSize = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(count / pageSize));
}

/** Номерата за показване: първата, последната и съседите на текущата; null = „…“. */
export function pageWindow(page: number, total: number): Array<number | null> {
  const wanted = new Set([1, total, page - 1, page, page + 1].filter((p) => p >= 1 && p <= total));
  const sorted = [...wanted].sort((a, b) => a - b);
  const out: Array<number | null> = [];
  sorted.forEach((p, index) => {
    const previous = sorted[index - 1];
    if (index > 0 && previous !== undefined && p - previous > 1) out.push(null);
    out.push(p);
  });
  return out;
}

export function Pagination({
  page,
  totalPages,
  hrefFor,
  className,
}: {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
  className?: string;
}) {
  if (totalPages <= 1) return null;
  const current = Math.min(Math.max(1, page), totalPages);
  const cell = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-14 no-underline";
  return (
    <nav aria-label={t("nav.pagination.label")} className={cx("flex flex-wrap items-center justify-center gap-2", className)}>
      {current > 1 ? (
        <Link href={hrefFor(current - 1)} rel="prev" className={buttonClasses("quiet")}>
          <Icon name="back" />
          {t("nav.pagination.previous")}
        </Link>
      ) : null}
      <ul className="flex flex-wrap items-center gap-1">
        {pageWindow(current, totalPages).map((p, index) =>
          p === null ? (
            <li key={`gap-${index}`} aria-hidden="true" className="px-1 text-muted">
              …
            </li>
          ) : (
            <li key={p}>
              {p === current ? (
                <span aria-current="page" className={cx(cell, "border-2 border-main bg-tint font-semibold text-main")}>
                  <span className="sr-only">{t("nav.pagination.current", { page: p, total: totalPages })}</span>
                  <span aria-hidden="true">{p}</span>
                </span>
              ) : (
                <Link href={hrefFor(p)} className={cx(cell, "border border-line-control bg-surface font-semibold text-ink hover:border-main")}>
                  <span className="sr-only">{t("nav.pagination.page", { page: p })}</span>
                  <span aria-hidden="true">{p}</span>
                </Link>
              )}
            </li>
          ),
        )}
      </ul>
      {current < totalPages ? (
        <Link href={hrefFor(current + 1)} rel="next" className={buttonClasses("quiet")}>
          {t("nav.pagination.next")}
          <Icon name="arrow" />
        </Link>
      ) : null}
    </nav>
  );
}
