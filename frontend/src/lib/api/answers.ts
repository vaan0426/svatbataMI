import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { WeddingInput } from "./types";

/** Чакащите в профила отговори за сватбата и какво пречи днес да станат сватба. */
export interface WeddingAnswersResponse {
  wedding: WeddingInput | null;
  problems: Record<string, string[]>;
}

/** GET /api/auth/wedding-answers/ — само собствените. */
export function getWeddingAnswers(token: string): Promise<ApiResult<WeddingAnswersResponse>> {
  return api<WeddingAnswersResponse>({ path: "/api/auth/wedding-answers/", token });
}

/** DELETE /api/auth/wedding-answers/ — маха отговорите и бележката за тях (204). */
export function deleteWeddingAnswers(token: string): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: "/api/auth/wedding-answers/", token });
}
