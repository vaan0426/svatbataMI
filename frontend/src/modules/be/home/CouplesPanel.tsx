import Image from "next/image";

import { t } from "@/i18n";
import type { CoupleOfTheDay } from "@/lib/api/types";
import { formatDate, formatDayMonth } from "@/lib/format";
import { Badge, ButtonLink, cx, Icon, Polaroid } from "@/ui";

import { coupleNames, safeAddress } from "./couples";
import { CoupleSlider } from "./CoupleSlider";
import { HeartMark, PlacePicture } from "./drawings";
import { HeroPanel } from "./HeroPanel";

// „Днес се женят“: двойките на деня — имена, дата, къде е сватбата и техните снимки. Всичко
// тук е от сървъра на сайта; в браузъра работи само смяната на двойките (CoupleSlider).

/**
 * Снимките на двойката: голямата не се реже (и изправена се вижда цяла, без отрязани лица),
 * а втората и третата, ако ги има, са в полароид и в кръг. Мястото е запазено предварително.
 */
function CouplePhotos({ couple, first, turned }: { couple: CoupleOfTheDay; first: boolean; turned: boolean }) {
  const names = coupleNames(couple);
  const photos = couple.photos
    .slice(0, 3)
    .flatMap((address) => safeAddress(address) ?? [])
    .map((src, index) => ({
      src,
      alt: t("home.couples.photoAlt", { names, number: index + 1 }),
      width: 960,
      height: 640,
      // Снимка от друг адрес идва направо, без да я преработва нашият сървър.
      unoptimized: !src.startsWith("/"),
    }));
  const [main, second, third] = photos;
  if (!main) return null;
  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-[600px]">
      <div className="absolute inset-0 flex items-center justify-center">
        <Image
          {...main}
          alt={main.alt}
          sizes="(min-width: 640px) 600px, 92vw"
          loading={first ? "eager" : "lazy"}
          className={cx(
            "h-auto max-h-full w-auto max-w-full shrink-0 rounded-tile border-[6px] border-surface bg-surface shadow-float sm:border-8",
            turned ? "-rotate-[1.5deg]" : "rotate-[1.5deg]",
          )}
        />
      </div>
      {second ? (
        <Polaroid
          caption={formatDayMonth(couple.date)}
          tilt={turned ? "right" : "left"}
          sway
          className={cx("absolute -bottom-[3%] w-[38%] sm:w-[34%]", turned ? "right-0" : "left-0")}
        >
          <Image {...second} alt={second.alt} sizes="210px" />
        </Polaroid>
      ) : null}
      {third ? (
        <div
          className={cx(
            "motion-bob absolute top-0 aspect-square w-[26%] overflow-hidden rounded-full border-4 border-surface shadow-photo sm:border-[6px]",
            turned ? "left-0" : "right-0",
          )}
        >
          <Image {...third} alt={third.alt} sizes="160px" className="size-full object-cover" />
        </div>
      ) : null}
    </div>
  );
}

/** Име с повече букви не се побира цяло с най-едрия надпис и би се счупило по средата. */
const LONG_NAME = 10;

function CoupleSlide({ couple, first, turned, sample }: { couple: CoupleOfTheDay; first: boolean; turned: boolean; sample: boolean }) {
  const site = safeAddress(couple.site_url);
  const long = Math.max(couple.first_name.length, couple.second_name.length) > LONG_NAME;
  return (
    <div className="grid h-full items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-12 lg:gap-y-4">
      <p className="flex items-center justify-center gap-3 font-script text-34 leading-none text-rose lg:row-start-2 lg:justify-start">
        <HeartMark />
        {t("home.couples.today")}
      </p>
      <div className="lg:col-start-2 lg:row-span-4 lg:row-start-1">
        <CouplePhotos couple={couple} first={first} turned={turned} />
      </div>
      <div className="flex min-w-0 flex-col items-center gap-4 text-center lg:row-start-3 lg:items-start lg:text-left">
        <p className={cx("max-w-full font-display font-semibold italic text-main [overflow-wrap:anywhere]", long ? "text-hero" : "text-names")}>
          {couple.first_name}
          {"\u00a0"}
          <span className="font-script font-normal not-italic text-rose">{t("home.couples.and")}</span>
          <br />
          {couple.second_name}
        </p>
        <p className="flex items-center gap-2.5 text-18 font-extrabold">
          <Icon name="date" className="size-7 text-icon" />
          {formatDate(couple.date)}
        </p>
        <div className="flex w-full max-w-[420px] items-center gap-4 rounded-card bg-surface p-2.5 pr-5 text-left shadow-card">
          <PlacePicture className="w-[108px] shrink-0 rounded-control sm:w-[132px]" />
          <p className="flex min-w-0 flex-col gap-0.5">
            <span className="text-13 font-bold text-rose">{t("home.couples.where")}</span>
            <strong className="text-18 font-extrabold">{couple.city}</strong>
            {couple.place ? <span className="text-16 font-semibold text-muted">{couple.place}</span> : null}
          </p>
        </div>
        {site || sample ? (
          <div className="flex flex-wrap items-center justify-center gap-3.5 lg:justify-start">
            {site ? (
              <ButtonLink href={site} variant="accent" size="lg">
                {t("home.couples.toSite")}
                <Icon name="arrow" />
              </ButtonLink>
            ) : null}
            {sample ? <Badge tone="warning">{t("home.couples.sampleMark")}</Badge> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function CouplesPanel({
  couples,
  sample = false,
  className,
}: {
  couples: readonly CoupleOfTheDay[];
  /** Само за мострата на /vizia: всяка двойка носи „Примерна двойка“. */
  sample?: boolean;
  className?: string;
}) {
  return (
    <HeroPanel className={className}>
      <CoupleSlider
        slides={couples.map((couple, index) => ({
          id: String(couple.id),
          names: coupleNames(couple),
          content: <CoupleSlide couple={couple} first={index === 0 && !sample} turned={index % 2 === 1} sample={sample} />,
        }))}
      />
    </HeroPanel>
  );
}
