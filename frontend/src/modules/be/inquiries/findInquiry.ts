import { notFound } from "next/navigation";

import { getInquiry } from "@/lib/api";
import type { ApiFailure } from "@/lib/api/core";
import type { InquiryDetail } from "@/lib/api/inquiries";
import type { MeWedding } from "@/lib/api/types";

// Едно запитване по номера от адреса — за страницата му и за офертите по него.

export type FoundInquiry =
  | { ok: true; wedding: MeWedding; inquiry: InquiryDetail }
  | { ok: false; failure: ApiFailure };

/**
 * Почти винаги сватбата е една; при повече номерът се търси във всяка, която човекът чете.
 * Никъде го няма (чуждо, измислено, по скрита задача на другия) → „Няма такава страница“.
 */
export async function findInquiry(token: string, weddings: readonly MeWedding[], id: number): Promise<FoundInquiry> {
  for (const wedding of weddings) {
    const result = await getInquiry(token, wedding.id, id);
    if (result.ok) return { ok: true, wedding, inquiry: result.data };
    if (result.status !== 404) return { ok: false, failure: result };
  }
  notFound();
}
