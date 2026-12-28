import { notFound } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { listVenueMenus } from "@/lib/api";
import type { VenueMenu } from "@/lib/api/venues";
import { formatMoney } from "@/lib/format";
import { firmMenuHref, firmMenusHref, routes } from "@/lib/routes";
import { Badge, ButtonLink, Card, EmptyState, ErrorState } from "@/ui";

import { requireOwnVenue, venueCurrency } from "./access";
import { MenuForm } from "./MenuForm";
import { ScreenHead, ScreenNotes } from "./parts";
import { readSteps, type Query } from "./steps";

// „Менюта“ (модул RES): менютата на ресторанта и формата за ново меню.
// Редът, че менютата още не са на публичната страница, се маха с точката, която ги покаже там.

function MenuCard({ firm, menu, currency }: { firm: number; menu: VenueMenu; currency: string }) {
  return (
    <Card as="li">
      <h3 className="text-18 font-bold [overflow-wrap:anywhere]">{menu.name}</h3>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-14">
        <span>{t("res.menu.kindLine", { kind: t(`res.menu.kinds.${menu.variant}`) })}</span>
        <span className="font-bold">{t("res.menus.price", { amount: formatMoney(menu.price_per_person, currency) ?? "" })}</span>
        <span className="text-muted">
          {menu.items.length === 0 ? t("res.menus.noDishes") : tn("res.count.dishes", menu.items.length)}
        </span>
      </p>
      <p className="flex flex-wrap gap-2">
        <Badge tone={menu.is_active ? "outline" : "tint"}>
          {menu.is_active ? t("res.menus.active") : t("res.menus.inactive")}
        </Badge>
        <Badge tone={menu.allergens_confirmed ? "success" : "warning"}>
          {menu.allergens_confirmed ? t("res.menus.confirmed") : t("res.menus.unconfirmed")}
        </Badge>
      </p>
      <div className="mt-auto pt-1">
        <ButtonLink
          href={firmMenuHref(firm, menu.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t("res.menus.openName", { name: menu.name })}
        >
          {t("res.menus.open")}
        </ButtonLink>
      </div>
    </Card>
  );
}

export async function MenusScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnVenue(rawFirm);
  const [menus, currency] = await Promise.all([listVenueMenus(token, firm.id), venueCurrency(firm)]);
  const head = (
    <ScreenHead
      back={routes.myFirm}
      backLabel={t("res.back.myFirm")}
      title={t("res.pages.menus")}
      lead={
        <>
          <p>{t("res.menus.lead", { name: firm.name })}</p>
          <p className="mt-2 font-semibold text-ink">{t("res.menus.notPublic")}</p>
        </>
      }
      demo={session.isDemo}
    />
  );
  if (!menus.ok) {
    if (menus.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head}
        <ErrorState retryHref={firmMenusHref(firm.id)}>{errorMessage(menus)}</ErrorState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      {head}
      <ScreenNotes done={readSteps(query).done} unverified={unverified} />

      <section aria-labelledby="menus-title" className="flex flex-col gap-4">
        <h2 id="menus-title" className="text-26">
          {t("res.menus.listTitle")}
        </h2>
        {menus.data.length === 0 ? (
          <EmptyState title={t("res.menus.emptyTitle")}>{canWrite ? t("res.menus.emptyText") : null}</EmptyState>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {menus.data.map((menu) => (
              <MenuCard key={menu.id} firm={firm.id} menu={menu} currency={currency} />
            ))}
          </ul>
        )}
      </section>

      {canWrite ? (
        <section aria-labelledby="add-menu-title" className="flex flex-col gap-4">
          <h2 id="add-menu-title" className="text-26">
            {t("res.menu.addTitle")}
          </h2>
          <Card>
            <MenuForm mode="create" firm={firm.id} currency={currency} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}
