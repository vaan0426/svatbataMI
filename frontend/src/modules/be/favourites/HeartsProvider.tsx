"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { HeartsState } from "./state";

// Сървърът пуска loadHearts() без да го чака; тук обещанието стига до всяко сърце на
// страницата. Без доставчик няма сърца — така картата на началната страница остава обща.

const HeartsContext = createContext<Promise<HeartsState> | null>(null);

export function HeartsProvider({ hearts, children }: { hearts: Promise<HeartsState>; children: ReactNode }) {
  return <HeartsContext value={hearts}>{children}</HeartsContext>;
}

export function useHeartsPromise(): Promise<HeartsState> | null {
  return useContext(HeartsContext);
}
