import { t } from "@/i18n";
import type { MeWedding, Wedding, WeddingRole } from "@/lib/api";
import { routes, searchHref } from "@/lib/routes";

import { isActiveWedding } from "../../mg/wedding/plan";
import { guestsText, weddingDaysLeft, whenPassed, whenText } from "../../mg/wedding/when";

import { BriefCard } from "./BriefCard";

// Сватбата накратко горе на началната страница: името, датата, градът и гостите. Сумата на
// бюджета и имената на кумовете нарочно ги няма: страницата често е отворена пред други хора.
// Коя сватба се показва, решава HomePanel със същата функция като другите екрани. „Кога“ и
// гостите са със същите думи като в „Моята сватба“ (mg/wedding/when.ts).

const chip = "rounded-full bg-tint px-3 py-1 text-14 font-semibold text-ink";

// Поканеният вижда ролята си: партньорът — с изречение под данните, помощникът — още в
// малкия ред отгоре, защото сватбата не е негова.
const eyebrowFor = (role: WeddingRole | undefined) =>
  t(role === "helper" ? "home.mine.helperEyebrow" : "home.mine.eyebrow");

function RoleLine({ role, passed = false }: { role: WeddingRole | undefined; passed?: boolean }) {
  if (role !== "partner") return null;
  return <p className="text-14 text-muted">{t(passed ? "wedding.summary.rolePartnerPassed" : "wedding.summary.rolePartner")}</p>;
}

const toWedding = () => ({ href: routes.myWedding, label: t("home.mine.toWedding") });

// Планирането на двойката е „Моята сватба“: бутонът към нея спуска завесата „Започвам
// планирането…“. При минала сватба няма какво да се планира — връзката е обикновена.
const planning = (label: string) => ({ href: routes.myWedding, label, starting: t("home.steps.plan.starting") });

export function WeddingBrief({
  wedding,
  me,
  cityName,
  isDemo = false,
  now,
  sample,
}: {
  wedding: Pick<Wedding, "title" | "city" | "expected_guests" | "guests_from"> & Parameters<typeof whenText>[0];
  me: Pick<MeWedding, "my_role"> | null;
  /** Името на града на български; null — не е избран или списъкът с градовете не се зареди. */
  cityName: string | null;
  isDemo?: boolean;
  now?: Date;
  sample?: { titleId: string };
}) {
  const passed = !isActiveWedding(wedding, now);
  const left = passed ? null : weddingDaysLeft(wedding, now);
  const guests = guestsText(wedding);
  // Избран град без име (списъкът не дойде) не се пише като „не е избран“.
  const city = wedding.city ? cityName : t("wedding.summary.cityUnknown");

  return (
    <BriefCard
      eyebrow={eyebrowFor(me?.my_role)}
      title={wedding.title}
      action={passed ? toWedding() : planning(t("home.mine.continue"))}
      more={{ href: searchHref({ city: wedding.city }), label: t("home.mine.findFirms") }}
      isDemo={isDemo}
      sample={sample}
    >
      <ul className="flex flex-wrap gap-2">
        <li className={chip}>{whenText(wedding) ?? t("wedding.summary.dateUnknown")}</li>
        {left ? <li className={chip}>{left}</li> : null}
        {whenPassed(wedding, now) ? <li className={chip}>{t("wedding.ranges.passed")}</li> : null}
        {city ? <li className={chip}>{city}</li> : null}
        {guests ? <li className={chip}>{guests}</li> : null}
      </ul>
      {passed ? <p className="text-14 font-semibold text-ink">{t("home.mine.passed")}</p> : null}
      <RoleLine role={me?.my_role} passed={passed} />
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
      title={title ?? eyebrowFor(role)}
      action={planning(t("home.mine.continue"))}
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
      action={planning(t(isDemo ? "home.mine.toWedding" : "home.mine.create"))}
      more={{ href: routes.search, label: t("home.mine.searchDirect") }}
      isDemo={isDemo}
    >
      <p className="text-14 text-muted">{t("home.mine.noWeddingText")}</p>
    </BriefCard>
  );
}
