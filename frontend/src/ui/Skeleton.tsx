import { t } from "@/i18n";

import { cx } from "./cx";

/** Сив блок, докато се зарежда. С lines — няколко реда текст. */
export function Skeleton({ className, lines }: { className?: string; lines?: number }) {
  if (lines && lines > 1) {
    return (
      <div className={cx("flex flex-col gap-2", className)} aria-hidden="true">
        {Array.from({ length: lines }, (_, index) => (
          <div key={index} className={cx("h-4 animate-pulse rounded-chip bg-tint-strong", index === lines - 1 && "w-2/3")} />
        ))}
      </div>
    );
  }
  return <div aria-hidden="true" className={cx("animate-pulse rounded-control bg-tint-strong", className ?? "h-4 w-full")} />;
}

/** Цяла страница „зарежда се“: заглавие и няколко реда, с текст за екранните четци. */
export function PageSkeleton() {
  return (
    <div role="status" aria-live="polite" data-page-skeleton="" className="flex flex-col gap-6 py-8">
      <span className="sr-only">{t("states.loading")}</span>
      <Skeleton className="h-9 w-2/3 max-w-md" />
      <Skeleton lines={3} className="max-w-prose" />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    </div>
  );
}
