import Image from "next/image";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { Badge, Polaroid, RoseCorner } from "@/ui";

import { HeartMark } from "./drawings";
import { freePhoto } from "./freePhotos";
import { HeroPanel } from "./HeroPanel";
import { HomeEyebrow, HomeLead, HomeTitle } from "./HomeHeadline";

// Горната част в ден без сватба (образец „Home A — empty“): заглавието и поканата за началото вляво,
// свободни снимки в рамки вдясно, а долу — редът за бъдещето с „Предстои“ (не е бутон).

function PhotoCollage() {
  return (
    <div className="relative mx-auto aspect-[54/43] w-full max-w-[540px]">
      <div className="absolute left-[6%] top-[5%] aspect-[47/33] w-[87%] rotate-[1.5deg] overflow-hidden rounded-tile border-[6px] border-surface bg-surface shadow-float sm:border-8">
        <Image {...freePhoto("hands")} alt={freePhoto("hands").alt} sizes="(min-width: 640px) 470px, 82vw" loading="eager" className="size-full object-cover object-[30%_50%]" />
      </div>
      <RoseCorner className="absolute -bottom-[6%] -right-[4%] w-[44%] [&>svg]:overflow-visible" />
      <Polaroid caption={t("home.photos.bouquetCaption")} sway className="absolute -left-[1%] bottom-0 w-[37%]">
        <Image {...freePhoto("bouquet")} alt={freePhoto("bouquet").alt} sizes="200px" />
      </Polaroid>
      <div className="motion-bob absolute -right-[1%] -top-[2%] aspect-square w-[29%] overflow-hidden rounded-full border-4 border-surface shadow-photo sm:border-[6px]">
        <Image {...freePhoto("evening")} alt={freePhoto("evening").alt} sizes="160px" className="size-full object-cover object-[45%_40%]" />
      </div>
    </div>
  );
}

/** „Жените се скоро?“ — казва какво ще може; още го няма, затова носи „Предстои“. */
export function FutureLine() {
  return (
    <div className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:px-6 sm:py-3.5">
      <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-blob-b bg-pad-rose">
        <HeartMark />
      </span>
      <p className="min-w-0 text-16 sm:flex-1 sm:basis-80 font-semibold">
        <em className="mr-1 font-display text-21 text-main">{t("home.future.question")}</em> {t("home.future.text")}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Badge tone="outline">{t("states.coming")}</Badge>
        <p className="text-14 font-semibold text-muted">{t("home.future.consent")}</p>
      </div>
    </div>
  );
}

export function HomeHero({ search }: { search: ReactNode }) {
  return (
    <HeroPanel className="pb-6 sm:pb-9">
      <div className="grid items-center gap-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)] lg:gap-11 xl:grid-cols-[minmax(0,1fr)_minmax(0,490px)]">
        <div className="flex min-w-0 flex-col gap-4">
          <HomeEyebrow />
          <HomeTitle />
          <HomeLead />
          <div className="pt-2">{search}</div>
        </div>
        <PhotoCollage />
      </div>
      <div className="pt-9">
        <FutureLine />
      </div>
    </HeroPanel>
  );
}
