import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { Badge } from "@/ui";

import type { SetupAnswers } from "../../mg/setup/answers";
import { SetupReview } from "../../mg/setup/SetupReview";
import { DraftBrief } from "../home/DraftBrief";
import { SetupCard } from "../home/SetupCard";
import { WeddingBrief } from "../home/WeddingBrief";

// Мостра на /vizia: картата „Започнете със своята сватба“ в двете си широчини, картата на
// върналия се посетител, прегледът на отговорите и картата, която вижда влязла двойка. Данните
// са примерни; мострите не изпращат нищо и нямат връзки. Така се виждат и с пробен профил,
// а подредбата „на един ред“ иначе се вижда само в ден с двойка.

function sampleCities(): City[] {
  return (["sofia", "plovdiv", "varna"] as const).map((slug) => ({
    slug,
    name: t(`look.setupSample.cities.${slug}`),
    name_en: slug,
    country: "BG",
    latitude: 0,
    longitude: 0,
    business_count: 0,
  }));
}

function Sample({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-14 font-bold">{label}</p>
        <Badge tone="warning">{t("look.setupSample.mark")}</Badge>
      </div>
      <div className={className}>{children}</div>
    </div>
  );
}

/** Дата около девет месеца напред, за да не „мине“ примерната сватба. */
const sampleDate = () => todayIso(new Date(Date.now() + 270 * 86_400_000));

/** Примерни отговори: сезон и граници, за да се види как се четат. */
function sampleAnswers(): SetupAnswers {
  return {
    city: "plovdiv",
    budgetFrom: 12_000,
    budgetTo: 18_000,
    guestsFrom: 80,
    guestsTo: 120,
    when: { kind: "seasons", seasons: ["summer", "autumn"], year: Number(todayIso().slice(0, 4)) + 1 },
    bride: t("look.setupSample.bride"),
    groom: t("look.setupSample.groom"),
  };
}

export function SetupSample() {
  const cities = sampleCities();
  const today = todayIso();
  return (
    <div className="flex flex-col gap-6">
      <Sample label={t("look.setupSample.column")} className="max-w-[570px]">
        <SetupCard cities={cities} today={today} sample={{ titleId: "setup-sample-column" }} />
      </Sample>
      <Sample label={t("look.setupSample.row")} className="max-w-[980px]">
        <SetupCard cities={cities} today={today} sample={{ titleId: "setup-sample-row" }} />
      </Sample>
      <Sample label={t("look.setupSample.returning")} className="max-w-[570px]">
        <DraftBrief answers={sampleAnswers()} cities={cities} today={today} sample={{ titleId: "setup-sample-returning" }} />
      </Sample>
      <Sample label={t("look.setupSample.review")} className="max-w-[640px]">
        <SetupReview answers={sampleAnswers()} cities={cities} today={today} sample />
      </Sample>
      <Sample label={t("look.setupSample.couple")} className="max-w-[570px]">
        <WeddingBrief
          wedding={{
            title: t("look.setupSample.names"),
            date: sampleDate(),
            city: "plovdiv",
            expected_guests: 100,
          }}
          me={{ my_role: "owner" }}
          cityName={t("look.setupSample.cities.plovdiv")}
          sample={{ titleId: "setup-sample-couple" }}
        />
      </Sample>
    </div>
  );
}
