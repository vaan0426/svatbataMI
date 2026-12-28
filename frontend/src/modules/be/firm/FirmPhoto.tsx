import { t } from "@/i18n";
import { cx, KindIcon } from "@/ui";

import { safeHttpUrl } from "./helpers";

// Снимка на фирма в съотношение 4:3. Без снимка (или с неправилен адрес) —
// много светло поле с тънка рамка, иконата на вида и „Още няма снимки“.

export function FirmPhoto({
  src,
  alt,
  kind,
  compact = false,
  className,
}: {
  src: string | null | undefined;
  alt: string;
  /** Видът на фирмата — за иконата на празното поле. */
  kind: string;
  /** В списък: на тесен екран празното поле е по-ниско (2:1). Истинската снимка остава 4:3. */
  compact?: boolean;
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
  // Бялото кръгче отделя розовите икони от розовото поле.
  return (
    <div
      className={cx(
        "flex w-full flex-col items-center justify-center gap-2 rounded-control border border-line bg-tint p-3 text-center text-13 text-muted",
        compact ? "aspect-[2/1] sm:aspect-[4/3]" : "aspect-[4/3]",
        className,
      )}
    >
      <span className="grid place-items-center rounded-full bg-surface p-1.5">
        <KindIcon kind={kind} size={compact ? "sm" : "lg"} />
      </span>
      <span>{t("common.noPhoto")}</span>
    </div>
  );
}
