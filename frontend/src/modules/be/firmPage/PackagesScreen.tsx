import { t } from "@/i18n";
import { getOwnerPage, listOwnerPackages } from "@/lib/api";
import type { OwnerPackage } from "@/lib/api/firmPage";
import { DELETE_STEP_PARAM, EDIT_STEP_PARAM, firmMenusHref, firmPackagesHref, stepHref } from "@/lib/routes";
import { Badge, Card, EmptyState, Notice } from "@/ui";

import { requireOwnFirm } from "../deals/firm/access";
import { packagePrice } from "../firm/helpers";

import { moneyInput, PRICING } from "./form";
import { LoadFailed } from "./load";
import { DeletePackageForm, PackageForm, PackageRows, RowButtons } from "./PackageForms";
import { ScreenHead, ScreenNotes, TextLink } from "./parts";
import { DONE, editStep, readDone, removeStep, type Query } from "./steps";

// „Услуги и цени“ (модул BE): всички услуги на фирмата, и скритите, по нейния ред. Промяната и
// триенето са стъпки в адреса. Пробният профил вижда само списъка.

function values(pkg: OwnerPackage): Record<string, string> {
  return {
    name: pkg.name,
    description: pkg.description,
    pricing: pkg.price === null ? PRICING.request : PRICING.priced,
    price: moneyInput(pkg.price),
    unit: pkg.unit || "event",
    is_active: pkg.is_active ? "1" : "",
  };
}

export async function PackagesScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnFirm(rawFirm);
  const [result, page] = await Promise.all([listOwnerPackages(token, firm.id), getOwnerPage(token, firm.id)]);
  const failure = !result.ok ? result : !page.ok ? page : null;
  if (!result.ok || !page.ok) {
    return failure ? (
      <LoadFailed failure={failure} title={t("firmPage.pages.packages")} eyebrow={firm.name} retryHref={firmPackagesHref(firm.id)} />
    ) : null;
  }
  const writes = canWrite && !unverified;
  const packages = result.data;
  const currency = page.data.currency;
  const base = firmPackagesHref(firm.id);
  const editing = writes ? editStep(query) : "";
  const removing = writes ? removeStep(query) : "";

  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={page.data.name} title={t("firmPage.pages.packages")} lead={t("firmPage.packages.lead")} demo={session.isDemo} />
      <ScreenNotes done={readDone(query, [DONE.packageSaved, DONE.packageRemoved, DONE.packageOnRequest])} unverified={unverified} />
      {page.data.category === "venue" ? (
        <Notice action={<TextLink href={firmMenusHref(firm.id)}>{t("firmPage.packages.toMenus")}</TextLink>}>
          {t("firmPage.packages.venueNote")}
        </Notice>
      ) : null}

      <section aria-labelledby="packages-title" className="flex flex-col gap-4">
        <h2 id="packages-title" className="text-26">
          {t("firmPage.packages.listTitle")}
        </h2>
        {packages.length === 0 ? (
          <EmptyState title={t("firmPage.packages.emptyTitle")}>{writes ? t("firmPage.packages.emptyText") : null}</EmptyState>
        ) : (
          <PackageRows>
            <ul className="grid gap-4 lg:grid-cols-2">
              {packages.map((pkg, index) => {
                const price = packagePrice(pkg, currency);
                const id = String(pkg.id);
                return (
                  <Card as="li" key={pkg.id} className={editing === id ? "lg:col-span-2" : undefined}>
                    {editing === id ? (
                      <>
                        <h3 className="text-18 font-bold">{t("firmPage.packages.editTitle")}</h3>
                        <PackageForm
                          firm={firm.id}
                          id={pkg.id}
                          currency={currency}
                          initial={values(pkg)}
                          savedPrice={pkg.price === null ? null : price}
                          cancelHref={base}
                        />
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="min-w-0 text-18 font-bold [overflow-wrap:anywhere]">{pkg.name}</h3>
                          {pkg.is_active ? null : <Badge tone="warning">{t("firmPage.packages.hidden")}</Badge>}
                        </div>
                        {pkg.description.trim() ? (
                          <p className="whitespace-pre-line text-14 text-muted [overflow-wrap:anywhere]">{pkg.description.trim()}</p>
                        ) : null}
                        {price ? <p className="text-16 font-extrabold text-main">{price}</p> : null}
                        {pkg.is_active ? null : <p className="text-13 text-muted">{t("firmPage.packages.hiddenNote")}</p>}
                        {writes && removing === id ? (
                          <DeletePackageForm firm={firm.id} id={pkg.id} cancelHref={base} />
                        ) : writes ? (
                          <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-line pt-3">
                            <TextLink
                              href={stepHref(base, EDIT_STEP_PARAM, pkg.id)}
                              label={t("firmPage.packages.editName", { name: pkg.name })}
                            >
                              {t("firmPage.packages.edit")}
                            </TextLink>
                            <RowButtons
                              firm={firm.id}
                              id={pkg.id}
                              name={pkg.name}
                              active={pkg.is_active}
                              earlier={index > 0}
                              later={index < packages.length - 1}
                            />
                            <TextLink
                              href={stepHref(base, DELETE_STEP_PARAM, pkg.id)}
                              label={t("firmPage.packages.removeName", { name: pkg.name })}
                            >
                              {t("firmPage.packages.remove")}
                            </TextLink>
                          </div>
                        ) : null}
                      </>
                    )}
                  </Card>
                );
              })}
            </ul>
          </PackageRows>
        )}
      </section>

      {writes ? (
        <section aria-labelledby="add-title" className="flex flex-col gap-4">
          <h2 id="add-title" className="text-26">
            {t("firmPage.packages.addTitle")}
          </h2>
          <Card className="max-w-3xl">
            <PackageForm firm={firm.id} currency={currency} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}
