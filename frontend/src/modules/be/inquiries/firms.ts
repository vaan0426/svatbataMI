import { getBusiness } from "@/lib/api";

// Каквото запитването не носи за фирмата — примерна ли е, откъде е и има ли още страница —
// идва от публичната ѝ страница (пазена около минута, както навсякъде).

export type FirmFacts = { shown: true; isDemo: boolean; city: string } | { shown: false };

/** По номера на фирмата. Фирма, за която сървърът не отговори, липсва: за нея нищо не се твърди. */
export async function loadFirmFacts(ids: readonly number[]): Promise<Map<number, FirmFacts>> {
  const found = new Map<number, FirmFacts>();
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const result = await getBusiness(id);
      if (result.ok) found.set(id, { shown: true, isDemo: result.data.is_demo, city: result.data.city.name });
      else if (result.status === 404) found.set(id, { shown: false });
    }),
  );
  return found;
}
