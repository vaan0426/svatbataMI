import { t } from "@/i18n";
import type { DealTerms, DealVersion } from "@/lib/api/deals";
import { categoryLabel } from "@/lib/categories";
import { Card } from "@/ui";

import { Facts } from "./parts";
import { day, dayOf, money } from "./wording";

// Заключеният текст на версия, направен четим — само каквото пази сървърът. Ползват го и
// двете страни: то е един и същ текст за двойката и за фирмата.

function Text({ children }: { children: string }) {
  return <span className="block whitespace-pre-line font-normal">{children || t("deals.terms.notWritten")}</span>;
}

export function TermsText({ terms }: { terms: DealTerms }) {
  const { offer, seller } = terms;
  const sellerRows = (
    [
      [t("deals.terms.name"), seller.name],
      [t("deals.terms.kind"), categoryLabel(seller.kind)],
      [t("deals.terms.city"), seller.city],
      [t("deals.terms.address"), seller.address],
      [t("deals.terms.phone"), seller.phone],
      [t("deals.terms.website"), seller.website],
    ] as const
  ).filter(([, value]) => value !== "");
  return (
    <div className="flex flex-col gap-5">
      <Facts
        className="sm:grid-cols-3"
        rows={[
          [t("deals.terms.finalPrice"), money(offer.final_price, offer.currency)],
          [
            t("deals.terms.deposit"),
            Number(offer.deposit_amount) > 0 ? money(offer.deposit_amount, offer.currency) : t("deals.terms.noDeposit"),
          ],
          [t("deals.terms.date"), day(offer.performance_date)],
        ]}
      />
      <Facts
        rows={[
          [t("deals.terms.included"), <Text key="included">{offer.included}</Text>],
          [t("deals.terms.cancellationTerms"), <Text key="terms">{offer.cancellation_terms}</Text>],
        ]}
      />
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <h3 className="text-18 font-bold">{t("deals.terms.sellerTitle")}</h3>
        <Facts className="sm:grid-cols-2 lg:grid-cols-3" rows={sellerRows} />
      </div>
    </div>
  );
}

/** Отпечатъкът — свит: малко хора го търсят, а сам дългият код само плаши. */
function Fingerprint({ hash }: { hash: string }) {
  return (
    <details className="text-13 text-muted">
      <summary className="flex min-h-11 cursor-pointer items-center underline">{t("deals.card.hashTitle")}</summary>
      <p className="max-w-lead pb-1">{t("deals.card.hashText")}</p>
      <p className="[overflow-wrap:anywhere]">{t("deals.card.hash", { hash })}</p>
    </details>
  );
}

/** Действащата версия: кога е приета и че е заключена, после текстът и отпечатъкът му. */
export function CurrentVersion({ version, cancelled }: { version: DealVersion; cancelled: boolean }) {
  return (
    <Card>
      <p className="text-14 font-bold">
        {t(cancelled ? "deals.card.versionCancelled" : "deals.card.version", { number: version.number })}
      </p>
      <p className="max-w-lead text-14 text-muted">{t("deals.card.locked", { date: dayOf(version.accepted_at) })}</p>
      <div className="border-t border-line pt-4">
        <TermsText terms={version.terms} />
      </div>
      <Fingerprint hash={version.hash} />
    </Card>
  );
}

/** По-ранните версии, свити; редът е на сървъра — най-новата първа. */
export function EarlierVersions({ versions, lead }: { versions: DealVersion[]; lead: string }) {
  if (versions.length === 0) return null;
  return (
    <section aria-labelledby="earlier-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="earlier-title" className="text-26">
          {t("deals.earlier.title")}
        </h2>
        <p className="max-w-lead text-14 text-muted">{lead}</p>
      </div>
      {versions.map((version) => (
        <details key={version.number} className="rounded-panel border border-line bg-surface shadow-card">
          <summary className="min-h-11 cursor-pointer px-5 py-4 text-16 font-bold">
            {t("deals.earlier.summary", {
              number: version.number,
              price: money(version.terms.offer.final_price, version.terms.offer.currency),
            })}
          </summary>
          <div className="flex flex-col gap-3 border-t border-line p-5">
            <p className="text-14 text-muted">{t("deals.earlier.accepted", { date: dayOf(version.accepted_at) })}</p>
            <TermsText terms={version.terms} />
            <Fingerprint hash={version.hash} />
          </div>
        </details>
      ))}
    </section>
  );
}
