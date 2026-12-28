import Link from "next/link";
import { notFound } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getVenueTerms } from "@/lib/api";
import type { VenueTerms } from "@/lib/api/venues";
import { formatMoney } from "@/lib/format";
import { firmHref, firmTermsHref, routes } from "@/lib/routes";
import { Card, ErrorState } from "@/ui";

import { requireOwnVenue, venueCurrency } from "./access";
import { ScreenHead, ScreenNotes } from "./parts";
import { quotedName } from "./quotedName";
import { termsFormValues } from "./terms";
import { TermsForm } from "./TermsForm";

// „Условия“ (модул RES): какво позволява ресторантът и какво двойката трябва да знае.
// Пробният профил вижда отговорите като списък — без форма.

/** Отговорите за четене: всеки въпрос с отговора му, и когато не е даден. */
function TermsList({ terms, currency }: { terms: VenueTerms; currency: string }) {
  const notSaid = t("res.terms.notSaid");
  const money = (value: string) => formatMoney(value, currency) ?? "";
  const rows: Array<[string, string]> = [
    [
      t("res.terms.ownDrinks"),
      terms.own_drinks ? t(`res.terms.ownDrinksOptions.${terms.own_drinks}`) : notSaid,
    ],
  ];
  if (terms.corkage_fee !== null && terms.corkage_unit) {
    rows.push([
      t("res.terms.corkageFeeName"),
      `${money(terms.corkage_fee)}, ${t(`res.terms.corkageUnits.${terms.corkage_unit}`).toLocaleLowerCase("bg")}`,
    ]);
  }
  rows.push(
    [t("res.terms.outsideCake"), terms.outside_cake ? t(`res.terms.outsideOptions.${terms.outside_cake}`) : notSaid],
    [
      t("res.terms.outsideCatering"),
      terms.outside_catering ? t(`res.terms.outsideOptions.${terms.outside_catering}`) : notSaid,
    ],
  );
  if (terms.outside_food_fee !== null) rows.push([t("res.terms.foodFeeName"), money(terms.outside_food_fee)]);
  rows.push(
    [
      t("res.terms.daysName"),
      terms.final_count_days === null
        ? notSaid
        : t("res.terms.daysBefore", { days: tn("res.count.days", terms.final_count_days) }),
    ],
    [
      t("res.terms.kitchen"),
      terms.has_kitchen === null ? notSaid : t(`res.terms.kitchenOptions.${terms.has_kitchen ? "yes" : "no"}`),
    ],
  );
  return (
    <dl className="flex flex-col gap-3">
      {rows.map(([question, answer]) => (
        <div key={question} className="flex flex-col gap-0.5">
          <dt className="text-13 font-bold text-muted">{question}</dt>
          <dd className="text-16 font-bold">{answer}</dd>
        </div>
      ))}
    </dl>
  );
}

export async function TermsScreen({ rawFirm }: { rawFirm: string }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnVenue(rawFirm);
  const [terms, currency] = await Promise.all([getVenueTerms(token, firm.id), venueCurrency(firm)]);
  const listed = firm.status === "approved" && firm.is_listed !== false;
  const head = (
    <ScreenHead
      back={routes.myFirm}
      backLabel={t("res.back.myFirm")}
      title={t("res.pages.terms")}
      lead={
        <>
          <p>{t("res.terms.lead", { name: quotedName(firm.name) })}</p>
          {listed ? (
            <>
              <p className="mt-2 font-semibold text-ink">
                {t("res.terms.onPage")}
                {canWrite ? ` ${t("res.terms.onPageLater")}` : null}
              </p>
              <Link href={firmHref(firm.id)} prefetch={false} className="inline-flex min-h-11 items-center font-bold underline">
                {t("res.terms.viewPage")}
              </Link>
            </>
          ) : (
            <p className="mt-2 font-semibold text-ink">
              {t(firm.status === "approved" ? "res.search.notListed" : "res.search.notApproved")}
            </p>
          )}
        </>
      }
      demo={session.isDemo}
    />
  );
  // Без прочетените условия няма форма: празна форма и „Запазете“ биха изтрили записаното.
  if (!terms.ok) {
    if (terms.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head}
        <ErrorState retryHref={firmTermsHref(firm.id)}>{errorMessage(terms)}</ErrorState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      {head}
      <ScreenNotes done={null} unverified={unverified} />
      <section aria-labelledby="terms-title" className="flex max-w-2xl flex-col gap-4">
        <h2 id="terms-title" className="text-26">
          {t("res.terms.formTitle")}
        </h2>
        <Card>
          {canWrite ? (
            <TermsForm firm={firm.id} currency={currency} initial={termsFormValues(terms.data)} />
          ) : (
            <TermsList terms={terms.data} currency={currency} />
          )}
        </Card>
      </section>
    </div>
  );
}
