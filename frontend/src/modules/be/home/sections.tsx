import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { routes, searchHref } from "@/lib/routes";
import { ButtonLink, Container, cx, ErrorState, Icon, KindTile, Polaroid, RoseCorner, SectionHeading } from "@/ui";

import { LookPicture, PlanPicture, SearchPicture, StepsPath, StepTurn, Wave } from "./drawings";
import { freePhoto } from "./freePhotos";

// Разделите на началната страница под горната част. Без връзка със сървъра:
// данните (видове, градове) идват отвън, за да се проверяват с проби.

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

/** Мрежата на видовете: по три на телефон и по седем на компютър — 21-те вида пълнят редовете. */
export const KIND_GRID = "grid grid-cols-2 gap-3 min-[380px]:grid-cols-3 sm:grid-cols-4 sm:gap-4 lg:grid-cols-7";

/** Видовете фирми като плочки: иконата на вида и името; водят към търсенето. */
export function KindCards({ kinds }: { kinds: readonly Category[] }) {
  return (
    <ul className={KIND_GRID}>
      {kinds.map((kind, index) => (
        <li key={kind.key}>
          <KindTile kind={kind.key} href={searchHref({ category: kind.key })} order={index} />
        </li>
      ))}
    </ul>
  );
}

/** Градовете с броя одобрени фирми. Град без фирми го казва направо и не е връзка. */
export function CityList({ cities }: { cities: readonly City[] | null }) {
  if (cities === null) return <ErrorState retryHref={routes.home} />;
  const allEmpty = cities.every((city) => city.business_count === 0);
  return (
    <div className="flex flex-col gap-4">
      {allEmpty ? <p className="max-w-lead text-16 text-muted">{t("home.cities.allEmpty")}</p> : null}
      <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {cities.map((city) => {
          const count = city.business_count > 0 ? tn("common.count.firms", city.business_count) : t("home.cities.none");
          const inner = (
            <>
              <span className="flex min-w-0 items-center gap-2.5 font-bold">
                <Icon name="place" className="size-6 text-icon" />
                {city.name}
              </span>
              <span className="text-14 text-muted">{count}</span>
            </>
          );
          const box = "flex min-h-13 items-center justify-between gap-3 rounded-card px-4 py-3";
          return (
            <li key={city.slug}>
              {city.business_count > 0 ? (
                <Link
                  href={searchHref({ city: city.slug })}
                  className={`motion-nudge ${box} bg-surface text-ink no-underline shadow-card hover:text-main`}
                >
                  {inner}
                </Link>
              ) : (
                <div className={`${box} border border-dashed border-line-strong text-ink`}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const STEPS = [
  { id: "search", picture: <SearchPicture />, number: "text-rose" },
  { id: "look", picture: <LookPicture />, number: "text-paid-text" },
  { id: "plan", picture: <PlanPicture />, number: "text-main" },
] as const;

/**
 * Как работи — три стъпки с картинки в розов раздел с вълнисти краища. На компютър са една до
 * друга, средната малко по-ниско; на телефон картинката и текстът си сменят страната.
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
                return (
                  <li key={step.id} className={cx(swapped && "lg:pt-9")}>
                    <div
                      className={cx(
                        "flex items-center gap-5 lg:flex-col lg:gap-4 lg:text-center",
                        swapped && "flex-row-reverse lg:flex-col",
                      )}
                    >
                      <div className="relative w-[45%] max-w-[330px] shrink-0 lg:w-full">
                        {step.picture}
                        <span
                          aria-hidden="true"
                          className={cx(
                            "absolute -top-2 grid size-12 place-items-center rounded-full bg-surface font-script text-34 leading-none shadow-card lg:-left-3 lg:right-auto lg:size-15",
                            swapped ? "right-0" : "-left-1",
                            step.number,
                          )}
                        >
                          {index + 1}
                        </span>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <h3 className="font-display text-21 font-semibold text-main sm:text-26">{t(`home.steps.${step.id}.title`)}</h3>
                        <p className="max-w-[320px] text-16 text-pretty text-muted-strong lg:mx-auto">{t(`home.steps.${step.id}.text`)}</p>
                      </div>
                    </div>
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
