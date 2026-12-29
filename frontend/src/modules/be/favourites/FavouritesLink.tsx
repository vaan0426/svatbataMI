"use client";

import Link from "next/link";
import { Suspense, use } from "react";

import { t } from "@/i18n";
import { favouritesPath } from "@/lib/routes";

import { useCarried } from "../inquiries/CarriedLinks";
import { withCarried } from "../inquiries/searchHrefs";

import { HeartSign } from "./HeartSign";
import { useHeartsPromise } from "./HeartsProvider";
import type { HeartsState } from "./state";

// „Любими: 3“ над резултатите — само за двойка. Броят е на редовете, които този човек вижда.

export function FavouritesLink() {
  const hearts = useHeartsPromise();
  if (!hearts) return null;
  return (
    <Suspense fallback={null}>
      <CountLink hearts={hearts} />
    </Suspense>
  );
}

function CountLink({ hearts }: { hearts: Promise<HeartsState> }) {
  const state = use(hearts);
  // Изборът и задачата отиват и в „Любими“: запитването оттам остава свързано със задачата.
  const carried = useCarried();
  if (state.mode !== "couple" && state.mode !== "demo") return null;
  return (
    <Link href={withCarried(favouritesPath, carried)} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 font-bold text-link underline">
      <HeartSign filled={state.marks.length > 0} />
      {t("favourites.link", { count: state.marks.length })}
    </Link>
  );
}
