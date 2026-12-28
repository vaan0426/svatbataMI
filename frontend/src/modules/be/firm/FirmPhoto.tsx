import { t } from "@/i18n";
import { categoryOf } from "@/lib/categories";
import { cx, ModuleSign } from "@/ui";

import { safeHttpUrl } from "./helpers";

// Снимка на фирма в съотношение 4:3. Без снимка (или с неправилен адрес) —
// светлолилаво поле с иконата на модула на вида и „Още няма снимки“.

export function FirmPhoto({
  src,
  alt,
  kind,
  className,
}: {
  src: string | null | undefined;
  alt: string;
  /** Видът на фирмата — за иконата на празното поле. */
  kind: string;
  className?: string;
}) {
  const url = safeHttpUrl(src);
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- по правилата: обикновен <img>, снимките са от сървъра
      <img
        src={url}
        alt={alt}
        loading="lazy"
        decoding="async"
        className={cx("aspect-[4/3] w-full rounded-control bg-tint-strong object-cover", className)}
      />
    );
  }
  return (
    <div
      className={cx(
        "flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-control bg-tint-strong p-3 text-center text-13 text-muted",
        className,
      )}
    >
      <ModuleSign code={categoryOf(kind).module} size="sm" />
      <span>{t("common.noPhoto")}</span>
    </div>
  );
}
