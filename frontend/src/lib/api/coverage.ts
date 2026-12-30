import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { CoverageScope } from "./types";

// Докъде работи фирмата, за този, който я управлява (BE; backend/apps/directory/coverage_views.py).
// Публичната страница получава същото с градовете в отговора за фирмата (BusinessDetail.coverage).

export interface OwnerCoverage {
  /** false — видът не пътува (ресторант, зала): няма какво да се избира. */
  can_choose: boolean;
  scope: CoverageScope;
  /** Само при „избрани градове“; своят град не е сред тях. */
  towns: string[];
  own_town: { slug: string; name: string };
}

export interface CoverageInput {
  scope: CoverageScope;
  towns: string[];
}

const coveragePath = (firm: number) => `/api/businesses/${encodeURIComponent(String(firm))}/coverage/`;

export function getOwnerCoverage(token: string, firm: number): Promise<ApiResult<OwnerCoverage>> {
  return api<OwnerCoverage>({ path: coveragePath(firm), token });
}

/** PUT — заменя целия избор. */
export function saveOwnerCoverage(token: string, firm: number, input: CoverageInput): Promise<ApiResult<OwnerCoverage>> {
  return api<OwnerCoverage>({ method: "PUT", path: coveragePath(firm), token, body: input });
}
