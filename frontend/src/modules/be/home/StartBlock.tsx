import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { planStartHref, routes, SETUP_STEPS, type SetupStep } from "@/lib/routes";
import { buttonClasses, CurtainLink, cx, Icon, IconPad, type SignName } from "@/ui";

import { Plate, PLATE_TITLE_ID, quietLink } from "./Plate";

// Поканата „Започнете да планирате своята сватба“ горе на началната страница. Самите въпроси са
// само на своята страница (/zapochnete): тук няма полета. Златният бутон спуска завесата с
// цветчетата (ui/Curtain.tsx) и отваря въпросите; без JavaScript е обикновена връзка.

type Asked = Exclude<SetupStep, "imena" | "pregled">;

/** Четирите неща, за които се пита. Думите и редът им са тези от прегледа на отговорите. */
const SIGNS: Record<Asked, SignName> = { kade: "place", byudzhet: "budget", gosti: "guests", koga: "date" };
const ASKED = SETUP_STEPS.filter((step): step is Asked => step in SIGNS);

/** За какво се пита: икони с думи на една линия. Не са връзки. */
function AskedRow() {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="absolute inset-x-[12.5%] top-[21px] border-t-2 border-dashed border-spot-rose @min-[440px]:top-[27px]"
      />
      <ul className="relative grid grid-cols-4">
        {ASKED.map((step) => (
          <li key={step} className="flex flex-col items-center gap-1.5 text-center">
            <IconPad name={SIGNS[step]} size="sm" className="ring-6 ring-surface @min-[440px]:size-14" />
            <span className="text-14 font-bold text-muted-strong">{t(`setup.rows.${step}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StartBlock({
  notice,
  sample,
}: {
  /** Обяснение най-горе в картата — когато сървърът не отговаря. */
  notice?: ReactNode;
  /** Само за мострата на /vizia: свое id на заглавието; бутонът и връзката не водят никъде. */
  sample?: { titleId: string };
}) {
  const titleId = sample?.titleId ?? PLATE_TITLE_ID;
  const Heading = sample ? "h3" : "h2";
  const button = buttonClasses("primary", "lg", false, "w-full px-4! @min-[440px]:w-auto @min-[440px]:px-7!");
  // До бутона, когато има място; иначе на свой ред под него.
  const direct = cx(quietLink, "mx-auto max-w-[212px] flex-1 basis-[182px] justify-center text-center @min-[440px]:mx-0 @min-[440px]:justify-start @min-[440px]:text-left");
  const label = (
    <>
      {t("home.start.action")}
      <Icon name="arrow" className="hidden size-5 @min-[270px]:block" />
    </>
  );
  return (
    <Plate>
      {notice}
      <section
        aria-labelledby={titleId}
        className="grid items-center gap-x-10 gap-y-5 @min-[800px]:grid-cols-[minmax(0,1fr)_minmax(0,340px)]"
      >
        <div className="flex flex-col gap-2">
          <Heading id={titleId} className="font-display text-26 font-semibold text-balance text-main">
            {t("home.start.title")}
          </Heading>
          <p className="text-16 text-balance text-muted">{t("home.start.text")}</p>
        </div>
        <div className="@min-[800px]:row-span-2">
          <AskedRow />
        </div>
        <div className="-mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 @min-[440px]:mb-0">
          {sample ? (
            <span className={button}>{label}</span>
          ) : (
            // Без предварително теглене: за влязъл човек адресът пренасочва.
            <CurtainLink href={planStartHref()} prefetch={false} starting={t("home.steps.plan.starting")} className={button}>
              {label}
            </CurtainLink>
          )}
          {sample ? (
            <span className={direct}>{t("home.start.direct")}</span>
          ) : (
            <Link href={routes.search} className={cx(direct, "hover:text-link-hover")}>
              {t("home.start.direct")}
            </Link>
          )}
        </div>
      </section>
    </Plate>
  );
}

/**
 * Докато се разбере кой гледа: празна карта с точния размер на поканата, за да не подскача
 * страницата. Без JavaScript тя би останала завинаги, затова на нейно място тогава е самата
 * покана — бутонът ѝ е обикновена връзка и въпросите работят и така.
 */
export function StartBlockSkeleton() {
  return (
    <>
      <div aria-hidden="true" className="relative noscript:hidden">
        <div className="invisible">
          <StartBlock sample={{ titleId: "home-start-loading" }} />
        </div>
        <div className="absolute inset-0 rounded-tile bg-surface p-5 shadow-float sm:p-7">
          <div className="size-full animate-pulse rounded-control bg-tint" />
        </div>
      </div>
      <noscript>
        <StartBlock />
      </noscript>
    </>
  );
}
