// Бутонът „Спрете движението“ в долната лента: коя бисквитка помни избора и как се слага.
// Самото спиране е CSS (globals.css), а движението с JavaScript (картата с улиците, завесата,
// плъзгачът с двойките) пита motionStopped(). Основната рамка
// (app/layout.tsx) пише признака на <html> според бисквитката. Без бисквитка движението следва
// настройката на устройството.

export const MOTION_COOKIE = "sm_mo";
/** Единствената стойност със значение; всяка друга значи „движението не е спирано“. */
export const MOTION_OFF = "off";
/** Една година. */
export const MOTION_MAX_AGE = 365 * 24 * 60 * 60;

/**
 * Само в браузъра: натиснат ли е бутонът — същият признак на <html>, по който спира CSS.
 * Пита го движението, което не е CSS.
 */
export function motionStopped(): boolean {
  return document.documentElement.getAttribute("data-motion") === MOTION_OFF;
}

export function motionCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: MOTION_MAX_AGE } as const;
}
