// Бутонът „Спрете движението“ в долната лента: коя бисквитка помни избора и как се слага.
// Самото спиране е само CSS (globals.css); основната рамка (app/layout.tsx) пише признака на
// <html> според бисквитката. Без бисквитка движението следва настройката на устройството.

export const MOTION_COOKIE = "sm_mo";
/** Единствената стойност със значение; всяка друга значи „движението не е спирано“. */
export const MOTION_OFF = "off";
/** Една година. */
export const MOTION_MAX_AGE = 365 * 24 * 60 * 60;

export function motionCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: MOTION_MAX_AGE } as const;
}
