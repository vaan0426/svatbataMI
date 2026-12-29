import { t } from "@/i18n";
import { Badge, Card } from "@/ui";

import { budgetText, guestsText, whenText } from "./when";

// Примери за /vizia: как се чете всеки вид „кога“ и „от – до“. Измислени стойности, не са
// на никоя сватба.

const NOTHING = { date: null, date_month_only: false, date_form: "" as const, date_choices: [] as string[], date_from: null, date_to: null };

const SAMPLES: Array<{ kind: "exact" | "month" | "dates" | "period" | "seasons" | "unknown"; wedding: Parameters<typeof whenText>[0] }> = [
  { kind: "exact", wedding: { ...NOTHING, date: "2028-06-12" } },
  { kind: "month", wedding: { ...NOTHING, date: "2028-06-30", date_month_only: true } },
  { kind: "dates", wedding: { ...NOTHING, date_form: "dates", date_choices: ["2028-06-12", "2028-06-19", "2028-06-26"] } },
  { kind: "period", wedding: { ...NOTHING, date_form: "period", date_from: "2028-05-01", date_to: "2028-06-30" } },
  { kind: "seasons", wedding: { ...NOTHING, date_form: "seasons", date_choices: ["2028-summer", "2028-autumn"] } },
  { kind: "unknown", wedding: NOTHING },
];

export function WhenSamples() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-18 font-bold">{t("wedding.ranges.samples.title")}</h3>
        <p className="text-14 text-muted">{t("wedding.ranges.samples.lead")}</p>
      </div>
      <Card>
        <p>
          <Badge>{t("wedding.ranges.samples.mark")}</Badge>
        </p>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SAMPLES.map(({ kind, wedding }) => (
            <div key={kind}>
              <dt className="text-13 font-bold text-muted">{t(`wedding.ranges.when.kinds.${kind}`)}</dt>
              <dd className="text-16 font-bold">{whenText(wedding) ?? t("wedding.summary.dateUnknown")}</dd>
            </div>
          ))}
          <div>
            <dt className="text-13 font-bold text-muted">{t("wedding.basics.rows.guests")}</dt>
            <dd className="text-16 font-bold">{guestsText({ guests_from: 80, expected_guests: 120 })}</dd>
          </div>
          <div>
            <dt className="text-13 font-bold text-muted">{t("wedding.basics.rows.budget")}</dt>
            <dd className="text-16 font-bold">{budgetText("15000.00", "18000.00")}</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
