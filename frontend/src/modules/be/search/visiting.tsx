import { t } from "@/i18n";
import { formatNumber } from "@/lib/format";
import { Badge, Icon } from "@/ui";

// Фирмите, които идват в търсения град отдругаде: знакът, двете числа и заглавието над тях.
// Ползват ги списъкът и картата на търсенето.

export function VisitingBadge({ city }: { city: string }) {
  return (
    <Badge tone="outline">
      <Icon name="place" className="size-4" />
      {t("coverage.search.from", { city })}
    </Badge>
  );
}

/** Колко са местните и колко идват отдругаде — с двоеточие, за да не трябва съгласуване по брой. */
export function VisitingCount({ town, total, visiting }: { town: string; total: number; visiting: number }) {
  const local = total - visiting;
  const values = { city: town, local: formatNumber(local), visiting: formatNumber(visiting) };
  return <p className="text-14 text-muted">{t(local > 0 ? "coverage.search.counts" : "coverage.search.noLocalCounts", values)}</p>;
}

export function VisitingHead({ id }: { id: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 id={id} className="font-sans text-18 font-bold">
        {t("coverage.search.title")}
      </h3>
      <p className="max-w-prose text-14 text-muted">{t("coverage.search.text")}</p>
    </div>
  );
}
