import type { ReactNode } from "react";

import type { CoupleOfTheDay } from "@/lib/api/types";
import { Container } from "@/ui";

import { CouplesPanel } from "./CouplesPanel";
import { HomeHeadline } from "./HomeHeadline";
import { HomeHero } from "./HomeHero";

// Горната част на началната страница. Две състояния: без двойка днес — свободни снимки и
// заглавието; с една или повече двойки — те са горе, поканата за началото (слотът `search`)
// се качва върху блока, а заглавието е под нея. Кое от двете се решава само от списъка.

const frame = "mx-auto w-full max-w-[1392px] sm:px-6";

export function HomeTop({ couples, search }: { couples: readonly CoupleOfTheDay[]; search: ReactNode }) {
  if (couples.length === 0) {
    return (
      <section className={frame}>
        <HomeHero search={search} />
      </section>
    );
  }
  return (
    <>
      <div className={frame}>
        <CouplesPanel couples={couples} className="pb-28" />
      </div>
      <Container className="relative -mt-[70px]">
        <div className="mx-auto max-w-[980px]">{search}</div>
      </Container>
      <Container className="pt-14">
        <HomeHeadline />
      </Container>
    </>
  );
}
