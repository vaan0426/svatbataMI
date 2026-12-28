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

/** Основната тема (младоженци, гости и публичните страници). */
export const BRAND_COLORS: readonly Swatch[] = [
  swatch("page", "#FFF9F6", "look.colors.page"),
  swatch("surface", "#FFFFFF", "look.colors.surface"),
  swatch("brand", "#5B2A6E", "look.colors.brand"),
  swatch("brand-gold", "#F0B429", "look.colors.brandGold"),
  swatch("ink", "#2B1B33", "look.colors.ink"),
  swatch("muted", "#5E4D66", "look.colors.muted"),
  swatch("muted-strong", "#4A3A52", "look.colors.mutedStrong"),
  swatch("link", "#5B2A6E", "look.colors.link"),
  swatch("link-hover", "#B8355F", "look.colors.linkHover"),
  swatch("rose", "#B8355F", "look.colors.rose"),
  swatch("main", "#5B2A6E", "look.colors.main"),
  swatch("main-dark", "#3A1B47", "look.colors.mainDark"),
  swatch("tint", "#FCEAED", "look.colors.tint"),
  swatch("tint-strong", "#FBE4E8", "look.colors.tintStrong"),
  swatch("lilac", "#F3E8F7", "look.colors.lilac"),
  swatch("sage", "#EAF4E8", "look.colors.sage"),
  swatch("line", "#F0DFE7", "look.colors.line"),
  swatch("line-strong", "#DCC6D4", "look.colors.lineStrong"),
  swatch("gold", "#E9B949", "look.colors.gold"),
  swatch("locked", "#FBEFC9", "look.colors.locked"),
  swatch("on-locked", "#5C4300", "look.colors.onLocked"),
  swatch("paid-text", "#6B4A00", "look.colors.paidText"),
];

/** Рамката на полетата — предложение, чака „да“ (поне 3:1 спрямо бяло и фона). */
export const CONTROL_COLORS: readonly Swatch[] = [swatch("line-control", "#8F6F8A", "look.controlColors.lineControl")];

/** Цветовете за състояния — предложение, чака „да“. */
export const STATE_COLORS: readonly Swatch[] = [
  swatch("success", "#2F6B3A", "look.stateColors.success"),
  swatch("success-bg", "#E2EFE2", "look.stateColors.successBg"),
  swatch("warning", "#5C4300", "look.stateColors.warning"),
  swatch("warning-bg", "#FBEFC9", "look.stateColors.warningBg"),
  swatch("error", "#B3261E", "look.stateColors.error"),
  swatch("error-bg", "#FDE4DE", "look.stateColors.errorBg"),
  swatch("info", "#5B2A6E", "look.stateColors.info"),
  swatch("info-bg", "#F3E8F7", "look.stateColors.infoBg"),
];

/** Цветовете на рисунките: само за икони, рози и листенца, никога за текст. */
export const DRAWING_COLORS: ReadonlyArray<{ token: string; hex: string }> = [
  { token: "icon", hex: "#5B2A6E" },
  { token: "spot-rose", hex: "#F2A7B8" },
  { token: "pad-rose", hex: "#FBE4E8" },
  { token: "spot-peach", hex: "#F7B58A" },
  { token: "pad-peach", hex: "#FDE7D6" },
  { token: "spot-lilac", hex: "#C9A7E0" },
  { token: "pad-lilac", hex: "#EEE3F6" },
  { token: "spot-sage", hex: "#9CCBA0" },
  { token: "pad-sage", hex: "#E2EFE2" },
  { token: "spot-gold", hex: "#EBC65A" },
  { token: "pad-gold", hex: "#FBEFC9" },
  { token: "spot-sky", hex: "#94C4E0" },
  { token: "pad-sky", hex: "#DFEEF6" },
  { token: "petal-line", hex: "#B8355F" },
  { token: "petal-heart", hex: "#D9486F" },
  { token: "petal-light", hex: "#FAD3DC" },
  { token: "petal-deep", hex: "#E77F9B" },
  { token: "petal-gold", hex: "#F3D88A" },
  { token: "petal-lilac", hex: "#DCC3EC" },
  { token: "leaf", hex: "#CFE3CF" },
  { token: "leaf-light", hex: "#DDEBD5" },
  { token: "leaf-line", hex: "#5F8F68" },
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
  { className: "text-hero", size: "34–52 px", use: "look.scale.hero" },
  { className: "text-names", size: "46–80 px", use: "look.scale.names" },
];

/** Заоблянията: класът, размерът и къде се ползва. */
export const RADII: ReadonlyArray<{ className: string; size: string; use: MessageKey }> = [
  { className: "rounded-chip", size: "10 px", use: "look.radii.chip" },
  { className: "rounded-control", size: "16 px", use: "look.radii.control" },
  { className: "rounded-button-lg", size: "18 px", use: "look.radii.buttonLg" },
  { className: "rounded-card", size: "24 px", use: "look.radii.card" },
  { className: "rounded-panel", size: "26 px", use: "look.radii.panel" },
  { className: "rounded-tile", size: "28 px", use: "look.radii.tile" },
  { className: "rounded-hero", size: "40 px", use: "look.radii.hero" },
  { className: "rounded-full", size: "999 px", use: "look.radii.full" },
];

/** Сенките: класът и къде се ползва. */
export const SHADOWS: ReadonlyArray<{ className: string; use: MessageKey }> = [
  { className: "shadow-card", use: "look.shadows.card" },
  { className: "shadow-lift", use: "look.shadows.lift" },
  { className: "shadow-float", use: "look.shadows.float" },
  { className: "shadow-photo", use: "look.shadows.photo" },
];

/** Светъл ли е цветът (за тъмна рамка около мострата). */
export function isLight(hex: string): boolean {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 200;
}
