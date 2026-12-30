import Link from "next/link";

import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import { firmDealsPath, firmHallsHref, firmHref, firmInquiriesHref, firmMenusHref, firmTermsHref } from "@/lib/routes";
import { Badge, Card, KindChip } from "@/ui";

import { FirmPageLinks } from "../firmPage/FirmPageLinks";

// Една фирма на профила: име, вид, състояние (чернова, чака одобрение, одобрена, върната за
// поправка, скрита), връзките, с които фирмата държи сама страницата, услугите и заетите си дни,
// и — само за фирма, която двойките виждат — връзка към публичната ѝ страница
// (за неодобрена и за непоказвана страницата дава 404). Ресторантът има и връзки към своите
// екрани (модул RES) — още преди одобрението, за да си въведе залите.

const LINK = "inline-flex min-h-11 items-center font-bold underline";

function VenueLinks({ firm }: { firm: MeBusiness }) {
  return (
    <ul aria-label={t("res.links.label", { name: firm.name })} className="flex flex-col border-t border-line pt-1">
      <li>
        <Link href={firmHallsHref(firm.id)} prefetch={false} className={LINK}>
          {t("res.links.halls")}
        </Link>
      </li>
      <li>
        <Link href={firmMenusHref(firm.id)} prefetch={false} className={LINK}>
          {t("res.links.menus")}
        </Link>
      </li>
      <li>
        <Link href={firmTermsHref(firm.id)} prefetch={false} className={LINK}>
          {t("res.links.terms")}
        </Link>
      </li>
    </ul>
  );
}

export function FirmCard({ firm }: { firm: MeBusiness }) {
  const approved = firm.status === "approved";
  const listed = approved && firm.is_listed !== false;
  const text = firm.status !== "approved" ? (`${firm.status}Text` as const) : listed ? "approvedText" : "approvedHiddenText";
  return (
    <Card as="article">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 text-18 font-bold [overflow-wrap:anywhere]">{firm.name}</h3>
        {approved ? (
          <Badge tone="success">{t("firmHome.list.approved")}</Badge>
        ) : (
          <Badge tone="warning">{t(`firmHome.list.${firm.status}`)}</Badge>
        )}
      </div>
      <div>
        <KindChip kind={firm.category} />
      </div>
      <p className="text-14 text-muted">{t(`firmHome.list.${text}`)}</p>
      {approved && firm.change_state ? (
        <p className="text-14 font-semibold">
          {t(
            firm.change_state === "returned"
              ? "firmHome.list.changeReturned"
              : listed
                ? "firmHome.list.changeWaiting"
                : "firmHome.list.changeWaitingHidden",
          )}
        </p>
      ) : null}
      {listed ? (
        <Link href={firmHref(firm.id)} className={LINK}>
          {t("firmHome.list.view")}
        </Link>
      ) : null}
      <FirmPageLinks firm={firm} />
      <div className="flex flex-wrap items-center gap-x-6 border-t border-line pt-1">
        <Link
          href={firmInquiriesHref(firm.id)}
          prefetch={false}
          className={LINK}
          aria-label={t("firmInquiries.cardLinkName", { name: firm.name })}
        >
          {t("firmInquiries.cardLink")}
        </Link>
        <Link
          href={firmDealsPath(firm.id)}
          prefetch={false}
          className={LINK}
          aria-label={t("deals.firm.linkName", { name: firm.name })}
        >
          {t("deals.firm.link")}
        </Link>
      </div>
      {firm.category === "venue" ? <VenueLinks firm={firm} /> : null}
    </Card>
  );
}
