"use server";

import { cookies, headers } from "next/headers";

import { MOTION_COOKIE, MOTION_OFF, motionCookieOptions } from "@/lib/motion";
import { isSecureRequest } from "@/lib/session/cookies";

/**
 * Спира движението, а при второ натискане го пуска (маха бисквитката). Важи за това устройство и
 * без вход — затова тук не се пита кой е влязъл. След смяна на бисквитка Next.js сам рисува
 * страницата и рамките ѝ наново.
 */
export async function toggleMotionAction(): Promise<void> {
  const store = await cookies();
  if (store.get(MOTION_COOKIE)?.value === MOTION_OFF) {
    store.delete(MOTION_COOKIE);
    return;
  }
  store.set(MOTION_COOKIE, MOTION_OFF, motionCookieOptions(isSecureRequest(await headers())));
}
