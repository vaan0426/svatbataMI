import { t } from "@/i18n";
import type { FirmOffer } from "@/lib/api/firmInquiries";
import { formatDate, formatMoney } from "@/lib/format";

import { Fact } from "./parts";

// Съдържанието на една оферта: точно полетата, които двойката получава от сървъра — същото в
// прегледа преди изпращане и после.

function Block({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-13 font-bold text-muted">{label}</dt>
      <dd className="whitespace-pre-line text-16 [overflow-wrap:anywhere]">{text}</dd>
    </div>
  );
}

export function OfferContent({ offer }: { offer: FirmOffer }) {
  const none = t("firmInquiries.offer.notFilled");
  const money = (value: string | null) => formatMoney(value, offer.currency) ?? none;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Fact label={t("firmInquiries.offer.fields.finalPrice")} value={money(offer.final_price)} />
        <Fact label={t("firmInquiries.offer.fields.deposit")} value={money(offer.deposit_amount)} />
        <Fact label={t("firmInquiries.offer.fields.performance")} value={formatDate(offer.performance_date) ?? none} />
        <Fact label={t("firmInquiries.offer.fields.validUntil")} value={formatDate(offer.valid_until) ?? none} />
      </dl>
      <dl className="flex min-w-0 flex-col gap-3">
        <Block label={t("firmInquiries.offer.fields.included")} text={offer.included || none} />
        <Block label={t("firmInquiries.offer.fields.note")} text={offer.withdrawal_note || none} />
        {offer.message ? <Block label={t("firmInquiries.offer.fields.message")} text={offer.message} /> : null}
      </dl>
    </div>
  );
}
