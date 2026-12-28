import type { MessageKey } from "@/i18n";

// Цветовете за /vizia: името на токена (класът bg-<токен>), кодът и текстовете.
// Кодовете трябва да са същите като в src/app/globals.css — пробата palette.test.ts ги сравнява.

export interface Swatch {
  /** Името на токена: --color-<token> в globals.css. */
  token: string;
  hex: string;
  name: MessageKey;
  use: MessageKey;
}

function swatch(token: string, hex: string, key: string): Swatch {
  return { token, hex, name: `${key}.name` as MessageKey, use: `${key}.use` as MessageKey };
}

/** Цветовете от образеца на екраните. */
export const BRAND_COLORS: readonly Swatch[] = [
  swatch("page", "#FBF9FC", "look.colors.page"),
  swatch("surface", "#FFFFFF", "look.colors.surface"),
  swatch("ink", "#2A1B33", "look.colors.ink"),
  swatch("muted", "#5E5266", "look.colors.muted"),
  swatch("muted-strong", "#4A3D52", "look.colors.mutedStrong"),
  swatch("link", "#5B2A6E", "look.colors.link"),
  swatch("link-hover", "#3A1B47", "look.colors.linkHover"),
  swatch("main", "#5B2A6E", "look.colors.main"),
  swatch("main-dark", "#3A1B47", "look.colors.mainDark"),
  swatch("night", "#2A1B33", "look.colors.night"),
  swatch("on-dark", "#EADFF0", "look.colors.onDark"),
  swatch("tint", "#F4EEF7", "look.colors.tint"),
  swatch("tint-strong", "#EFE6F4", "look.colors.tintStrong"),
  swatch("line", "#E6DCEC", "look.colors.line"),
  swatch("line-strong", "#CDBFD6", "look.colors.lineStrong"),
  swatch("gold", "#F0B429", "look.colors.gold"),
  swatch("locked", "#FDF3D6", "look.colors.locked"),
  swatch("on-locked", "#4A3200", "look.colors.onLocked"),
  swatch("paid-text", "#6B4A00", "look.colors.paidText"),
];

/** Рамката на полетата — предложение, чака „да“ (поне 3:1 спрямо бяло и фона). */
export const CONTROL_COLORS: readonly Swatch[] = [swatch("line-control", "#857394", "look.controlColors.lineControl")];

/** Цветовете за състояния — предложение, чака „да“. */
export const STATE_COLORS: readonly Swatch[] = [
  swatch("success", "#1E7A46", "look.stateColors.success"),
  swatch("success-bg", "#E6F4EC", "look.stateColors.successBg"),
  swatch("warning", "#4A3200", "look.stateColors.warning"),
  swatch("warning-bg", "#FDF3D6", "look.stateColors.warningBg"),
  swatch("error", "#B3261E", "look.stateColors.error"),
  swatch("error-bg", "#FBEAE8", "look.stateColors.errorBg"),
  swatch("info", "#5B2A6E", "look.stateColors.info"),
  swatch("info-bg", "#F4EEF7", "look.stateColors.infoBg"),
];

/** Размерите на буквите: класът, размерът и за какво е. */
export const TYPE_SCALE: ReadonlyArray<{ className: string; size: string; use: MessageKey }> = [
  { className: "text-12", size: "12 px", use: "look.scale.s12" },
  { className: "text-13", size: "13 px", use: "look.scale.s13" },
  { className: "text-14", size: "14 px", use: "look.scale.s14" },
  { className: "text-16", size: "16 px", use: "look.scale.s16" },
  { className: "text-18", size: "18 px", use: "look.scale.s18" },
  { className: "text-21", size: "21 px", use: "look.scale.s21" },
  { className: "text-26", size: "26 px", use: "look.scale.s26" },
  { className: "text-34", size: "34 px", use: "look.scale.s34" },
  { className: "text-hero", size: "36–60 px", use: "look.scale.hero" },
];

/** Заоблянията: класът, размерът и къде се ползва. */
export const RADII: ReadonlyArray<{ className: string; size: string; use: MessageKey }> = [
  { className: "rounded-chip", size: "8 px", use: "look.radii.chip" },
  { className: "rounded-control", size: "12 px", use: "look.radii.control" },
  { className: "rounded-button-lg", size: "14 px", use: "look.radii.buttonLg" },
  { className: "rounded-card", size: "16 px", use: "look.radii.card" },
  { className: "rounded-panel", size: "18 px", use: "look.radii.panel" },
  { className: "rounded-tile", size: "20 px", use: "look.radii.tile" },
  { className: "rounded-full", size: "999 px", use: "look.radii.full" },
];

/** Светъл ли е цветът (за тъмна рамка около мострата). */
export function isLight(hex: string): boolean {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 200;
}
