import type { ReactNode } from "react";

import { cx } from "./cx";
import type { Drawing, DrawingBlob, DrawingMotion, DrawingTone } from "./kindDrawings";
import { SIGN_DRAWINGS, type SignName } from "./signDrawings";

// Иконите „Линия с цвят“. Рисунките са в kindDrawings.tsx (видовете фирми) и
// signDrawings.tsx (общите знаци); тук е само как се показват. Иконата винаги е украса
// (aria-hidden) — името ѝ стои до нея или в label на <IconButton>.
// Оживява при посочване на връзката, бутона или .motion-host около нея (globals.css).

const motions: Record<DrawingMotion, string> = {
  wiggle: "motion-wiggle",
  hop: "motion-hop",
  pulse: "motion-pulse",
  draw: "motion-draw",
};

/** Самата рисунка: линията е в цвета на текста около нея, петното — от знаците spot-… */
export function DrawingSvg({ drawing, className }: { drawing: Drawing; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      className={cx("shrink-0", motions[drawing.motion], className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {drawing.art}
    </svg>
  );
}

const tones: Record<DrawingTone, string> = {
  rose: "bg-pad-rose",
  peach: "bg-pad-peach",
  lilac: "bg-pad-lilac",
  sage: "bg-pad-sage",
  gold: "bg-pad-gold",
  sky: "bg-pad-sky",
};

const blobs: Record<DrawingBlob, string> = {
  a: "rounded-blob-a",
  b: "rounded-blob-b",
  c: "rounded-blob-c",
  d: "rounded-blob-d",
};

/** xs — в чип; sm — до текст; md — в карта; lg — голяма плочка. */
export type IconSize = "xs" | "sm" | "md" | "lg";

const sizes: Record<IconSize, { pad: string; icon: string }> = {
  xs: { pad: "size-7", icon: "size-5" },
  sm: { pad: "size-11", icon: "size-7" },
  md: { pad: "size-14", icon: "size-8" },
  lg: { pad: "size-[88px]", icon: "size-[50px]" },
};

/** Рисунката върху мекото си петно. */
export function DrawingPad({ drawing, size = "sm", className }: { drawing: Drawing; size?: IconSize; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "motion-pad inline-grid shrink-0 place-items-center text-icon",
        sizes[size].pad,
        tones[drawing.tone],
        blobs[drawing.blob],
        className,
      )}
    >
      <DrawingSvg drawing={drawing} className={sizes[size].icon} />
    </span>
  );
}

/** Общ знак без петно, в цвета на текста: <Icon name="search" /> в бутон или ред. */
export function Icon({ name, className = "size-5" }: { name: SignName; className?: string }) {
  return <DrawingSvg drawing={SIGN_DRAWINGS[name]} className={className} />;
}

/** Общ знак върху петно: дата, място, гости … */
export function IconPad({ name, size, className }: { name: SignName; size?: IconSize; className?: string }) {
  return <DrawingPad drawing={SIGN_DRAWINGS[name]} size={size} className={className} />;
}

/** Кръгъл бял бутон само с икона. label е задължителен — четците го казват вместо иконата. */
export function IconButton({
  name,
  label,
  onClick,
  disabled,
  className,
}: {
  name: SignName;
  /** Какво прави бутонът, от речника. */
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "motion-nudge inline-grid size-[46px] shrink-0 place-items-center rounded-full bg-surface text-main shadow-card disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
    >
      <Icon name={name} className="size-6" />
    </button>
  );
}
