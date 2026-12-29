import { t, tn } from "@/i18n";
import type { MeWedding } from "@/lib/api/types";
import { ComingSoon, PlanMark } from "@/ui";

import { planKind } from "../wedding/plan";

// Платеният списък още го няма: един спокоен блок „Предстои“, без бутон и без цена. Числата за
// опитване идват от плана на сватбата (GET /api/auth/me/), не от кода.

const TRIALS = ["guest_details", "invitations", "seating"] as const;

export function DetailedListNote({ me }: { me: MeWedding | null }) {
  // Само на безплатния план: при платен пакет числата там са други и „без пакета“ не е вярно.
  const parts =
    me && planKind(me.plan) === "free"
      ? TRIALS.flatMap((key) => {
          const limit = me.features[key]?.limit;
          return limit ? [t("people.detailed.upTo", { amount: tn(`wedding.allowance.units.${key}`, limit) })] : [];
        })
      : [];
  return (
    <ComingSoon
      module="MG"
      sign="guests"
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t("people.detailed.title")}
          <PlanMark kind="paid" />
        </span>
      }
    >
      <p>{t("people.detailed.text")}</p>
      {parts.length > 0 ? <p className="mt-2">{t("people.detailed.trial", { parts: parts.join(", ") })}</p> : null}
    </ComingSoon>
  );
}
