import Image from "next/image";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { planStartHref, routes, searchByTown } from "@/lib/routes";
import { ButtonLink, Container, CurtainLink, cx, Icon, Polaroid, RoseCorner, SectionHeading } from "@/ui";

import { LookPicture, PlanPicture, SearchPicture, StepsPath, StepTurn, Wave } from "./drawings";
import { freePhoto } from "./freePhotos";

// Разделите на началната страница под горната част. Без връзка със сървъра.

/** Раздел с h2 и кратък увод. */
export function HomeSection({
  id,
  title,
  lead,
  align,
  ornament,
  children,
}: {
  id: string;
  title: string;
  lead?: string;
  align?: "left" | "center";
  ornament?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <Container className="flex flex-col gap-6 py-7 sm:py-9">
        <SectionHeading id={id} title={title} lead={lead} align={align} ornament={ornament} />
        {children}
      </Container>
    </section>
  );
}

const STEPS = [
  // „Търсите“: първо градът, после видът фирма. „Разглеждате“: всички фирми, без филтър.
  { id: "search", picture: <SearchPicture />, number: "text-rose", href: searchByTown, prefetch: undefined },
  { id: "look", picture: <LookPicture />, number: "text-paid-text", href: routes.search, prefetch: undefined },
  // Без предварително теглене: за влязъл човек адресът пренасочва и пазен отговор би сбъркал накъде.
  { id: "plan", picture: <PlanPicture />, number: "text-main", href: planStartHref(), prefetch: false },
] as const;

/**
 * Как работи — три стъпки с картинки в розов раздел с вълнисти краища. На компютър са една до
 * друга, средната малко по-ниско; на телефон картинката и текстът си сменят страната.
 * Всяка стъпка е един прозорец — една връзка към своята страница. Оживяването при посочване и
 * при фокус е само CSS (globals.css и drawings.tsx). След натискане пада завесата с цветчетата
 * (ui/Curtain.tsx), докато дойде страницата.
 */
export function HowItWorks() {
  return (
    <section aria-labelledby="home-steps" className="py-4">
      <Wave />
      <div className="bg-tint py-4 sm:py-6">
        <Container className="flex flex-col gap-8">
          <SectionHeading id="home-steps" title={t("home.steps.title")} align="center" ornament={false} />
          <div className="relative">
            <StepsPath />
            <ol className="relative grid gap-3 lg:grid-cols-3 lg:gap-12">
              {STEPS.map((step, index) => {
                const swapped = index % 2 === 1;
                const ids = { title: `step-${step.id}-title`, text: `step-${step.id}-text`, action: `step-${step.id}-action` };
                // Отстъпите навън и навътре са равни: в покой стъпката стои, както стоеше без картата.
                return (
                  <li key={step.id} className={cx(swapped && "lg:pt-9")}>
                    <CurtainLink
                      href={step.href}
                      prefetch={step.prefetch}
                      starting={t(`home.steps.${step.id}.starting`)}
                      aria-labelledby={`${ids.title} ${ids.action}`}
                      aria-describedby={ids.text}
                      className={cx(
                        "motion-lift motion-window -m-2 flex items-center gap-5 rounded-panel p-2 text-ink no-underline hover:bg-surface hover:text-ink hover:shadow-card focus-visible:bg-surface active:bg-surface lg:-m-3 lg:flex-col lg:gap-4 lg:p-3 lg:text-center",
                        swapped && "flex-row-reverse lg:flex-col",
                      )}
                    >
                      <div className="relative w-[45%] max-w-[330px] shrink-0 lg:w-full">
                        {step.picture}
                        <span
                          aria-hidden="true"
                          className={cx(
                            "motion-hop absolute -top-2 grid size-12 place-items-center rounded-full bg-surface font-script text-34 leading-none shadow-card lg:-left-3 lg:right-auto lg:size-15",
                            swapped ? "right-0" : "-left-1",
                            step.number,
                          )}
                        >
                          {index + 1}
                        </span>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <h3 id={ids.title} className="font-display text-21 font-semibold text-main sm:text-26">
                          {t(`home.steps.${step.id}.title`)}
                        </h3>
                        <p id={ids.text} className="max-w-[320px] text-16 text-pretty text-muted-strong lg:mx-auto">
                          {t(`home.steps.${step.id}.text`)}
                        </p>
                        <span
                          id={ids.action}
                          className="flex items-center gap-1.5 text-14 font-bold text-link underline underline-offset-4 sm:text-16 lg:justify-center"
                        >
                          {t(`home.steps.${step.id}.action`)}
                          <Icon name="arrow" className="size-[18px]" />
                        </span>
                      </div>
                    </CurtainLink>
                    {index < STEPS.length - 1 ? <StepTurn flip={swapped} /> : null}
                  </li>
                );
              })}
            </ol>
          </div>
        </Container>
      </div>
      <Wave bottom />
    </section>
  );
}

/** Покана към фирмите — две снимки и пътят към „За фирми“, където е и техният списък. */
export function FirmsInvite() {
  return (
    <Container as="section" className="pb-10 pt-5">
      <div className="relative overflow-hidden rounded-tile bg-lilac p-5 sm:rounded-hero sm:p-9">
        <RoseCorner className="absolute -bottom-2 -right-2 hidden w-[240px] lg:block" />
        <div className="relative grid items-center gap-8 lg:grid-cols-[minmax(0,376px)_minmax(0,1fr)] lg:gap-14">
          <div className="relative mx-auto w-full max-w-[376px] pb-7 pr-8">
            <Image
              {...freePhoto("cups")}
              alt={freePhoto("cups").alt}
              sizes="(min-width: 640px) 340px, 80vw"
              className="h-auto w-full -rotate-[1.5deg] rounded-panel border-[6px] border-surface shadow-float sm:border-8"
            />
            <Polaroid caption={t("home.photos.ringsCaption")} tilt="right" sway className="absolute bottom-0 right-0 w-[48%] sm:w-[44%]">
              <Image {...freePhoto("rings")} alt={freePhoto("rings").alt} sizes="160px" className="object-left" />
            </Polaroid>
          </div>
          <div className="flex min-w-0 flex-col items-start gap-3 lg:pr-28">
            <h2 className="text-26 sm:text-34">{t("home.invite.title")}</h2>
            <p className="max-w-lead text-16 text-muted-strong">{t("home.invite.text")}</p>
            <ButtonLink href={routes.forFirms} variant="accent" size="lg" className="mt-2 py-2">
              {t("home.invite.action")}
            </ButtonLink>
          </div>
        </div>
      </div>
    </Container>
  );
}
