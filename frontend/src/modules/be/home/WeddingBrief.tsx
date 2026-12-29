import { t, tn } from "@/i18n";
import type { MeWedding, ProgrammeWedding, WeddingRole } from "@/lib/api";
import { formatDate, formatDaysLeft, formatMonthYear } from "@/lib/format";
import { routes, searchHref } from "@/lib/routes";

import { isActiveWedding } from "../../mg/wedding/plan";

import { BriefCard } from "./BriefCard";

// Сватбата накратко горе на началната страница: името, датата, градът и гостите. Сумата на
// бюджета и имената на кумовете нарочно ги няма: страницата често е отворена пред други хора.
// Коя сватба се показва, решава HomePanel със същата функция като другите екрани.

const chip = "rounded-full bg-tint px-3 py-1 text-14 font-semibold text-ink";

// Поканеният вижда ролята си: партньорът — с изречение под данните, помощникът — още в
// малкия ред отгоре, защото сватбата не е негова.
const eyebrowFor = (role: WeddingRole | undefined) =>
  t(role === "helper" ? "home.mine.helperEyebrow" : "home.mine.eyebrow");

function RoleLine({ role }: { role: WeddingRole | undefined }) {
  if (role !== "partner") return null;
  return <p className="text-14 text-muted">{t("wedding.summary.rolePartner")}</p>;
}

const toWedding = () => ({ href: routes.myWedding, label: t("home.mine.toWedding") });

export function WeddingBrief({
  wedding,
  me,
  cityName,
  isDemo = false,
  now,
  sample,
}: {
  wedding: Pick<ProgrammeWedding, "title" | "date" | "date_month_only" | "city" | "expected_guests">;
  me: Pick<MeWedding, "my_role"> | null;
  /** Името на града на български; null — не е избран или списъкът с градовете не се зареди. */
  cityName: string | null;
  isDemo?: boolean;
  now?: Date;
  sample?: { titleId: string };
}) {
  // Знае се само месецът: датата е последният му ден и не се показва, нито оставащите дни.
  const monthOnly = wedding.date_month_only === true;
  const date = monthOnly ? formatMonthYear(wedding.date) : formatDate(wedding.date);
  const passed = !isActiveWedding(wedding, now);
  const left = monthOnly || passed ? null : formatDaysLeft(wedding.date, now);
  // Избран град без име (списъкът не дойде) не се пише като „не е избран“.
  const city = wedding.city ? cityName : t("wedding.summary.cityUnknown");

  return (
    <BriefCard
      eyebrow={eyebrowFor(me?.my_role)}
      title={wedding.title}
      action={passed ? toWedding() : { href: routes.myWedding, label: t("home.mine.continue") }}
      more={{ href: searchHref({ city: wedding.city }), label: t("home.mine.findFirms") }}
      isDemo={isDemo}
      sample={sample}
    >
      <ul className="flex flex-wrap gap-2">
        <li className={chip}>{date ?? t("wedding.summary.dateUnknown")}</li>
        {left ? <li className={chip}>{left}</li> : null}
        {city ? <li className={chip}>{city}</li> : null}
        {wedding.expected_guests > 0 ? <li className={chip}>{tn("common.count.guests", wedding.expected_guests)}</li> : null}
      </ul>
      {passed ? <p className="text-14 font-semibold text-ink">{t("home.mine.passed")}</p> : null}
      <RoleLine role={me?.my_role} />
    </BriefCard>
  );
}

/**
 * Списъкът със сватби не дойде: само името от профила, без дата — профилът не казва дали се
 * знае само месецът. При повече от една сватба не се избира никоя: title е null.
 */
export function UnloadedWeddingBrief({
  title,
  role,
  isDemo,
}: {
  title: string | null;
  role: WeddingRole | undefined;
  isDemo: boolean;
}) {
  return (
    <BriefCard
      eyebrow={title ? eyebrowFor(role) : undefined}
      title={title ?? t("home.mine.eyebrow")}
      action={{ href: routes.myWedding, label: t("home.mine.continue") }}
      more={{ href: routes.search, label: t("home.mine.findFirms") }}
      isDemo={isDemo}
    >
      <p className="text-14 text-muted">{t("home.mine.loadFailed")}</p>
      <RoleLine role={role} />
    </BriefCard>
  );
}

/** Влязъл човек без сватба: пътят към нея. Пробният профил не създава — само отваря страницата. */
export function NoWeddingBrief({ isDemo }: { isDemo: boolean }) {
  return (
    <BriefCard
      title={t("home.mine.noWeddingTitle")}
      action={isDemo ? toWedding() : { href: routes.myWedding, label: t("home.mine.create") }}
      more={{ href: routes.search, label: t("home.mine.searchDirect") }}
      isDemo={isDemo}
    >
      <p className="text-14 text-muted">{t("home.mine.noWeddingText")}</p>
    </BriefCard>
  );
}
