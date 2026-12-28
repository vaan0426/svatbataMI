import Link from "next/link";

import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import { firmHref } from "@/lib/routes";
import { Badge, Card, KindChip } from "@/ui";

// Една фирма на профила: име, вид, състояние (чака одобрение / одобрена)
// и — само за одобрена — връзка към публичната ѝ страница (неодобрената дава 404).

export function FirmCard({ firm }: { firm: MeBusiness }) {
  const approved = firm.status === "approved";
  return (
    <Card as="article">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 text-18 font-bold [overflow-wrap:anywhere]">{firm.name}</h3>
        {approved ? (
          <Badge tone="dark">{t("firmHome.list.approved")}</Badge>
        ) : (
          <Badge tone="warning">{t("firmHome.list.pending")}</Badge>
        )}
      </div>
      <div>
        <KindChip kind={firm.category} />
      </div>
      <p className="text-14 text-muted">{approved ? t("firmHome.list.approvedText") : t("firmHome.list.pendingText")}</p>
      {approved ? (
        <Link href={firmHref(firm.id)} className="inline-flex min-h-11 items-center font-bold">
          {t("firmHome.list.view")}
        </Link>
      ) : null}
    </Card>
  );
}
