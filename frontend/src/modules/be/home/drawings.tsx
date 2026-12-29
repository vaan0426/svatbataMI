import type { ReactNode } from "react";

import { cx, RoseShape } from "@/ui";

// Рисунките само на началната страница, по образеца: картичката „къде е сватбата“ и трите
// картинки на „Как работи“. Украса са (aria-hidden); цветовете са от знаците в globals.css.

const LINE = { strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
/** Частта се движи около своята среда, не около ъгъла на рисунката. */
const PIVOT = "origin-center [transform-box:fill-box]";

function House({ at, roof }: { at: string; roof: string }) {
  return (
    <g transform={at} className="stroke-icon" strokeWidth="1.2" strokeLinejoin="round">
      <path className="fill-surface" d="M0 0v-9h13V0z" />
      <path className={roof} d="M-2-9L6.5-16 15-9z" />
      <path className="fill-spot-gold" d="M5 0v-5h3.5V0" />
    </g>
  );
}

function Pin({ at }: { at: string }) {
  return (
    <g transform={at}>
      <ellipse className="fill-ink opacity-20" cy="1.6" rx="9" ry="2.6" />
      <g className={cx("motion-bob", PIVOT)}>
        <path className="fill-petal-heart stroke-surface" d="M0 0S-13-12-13-22A13 13 0 0 1 13-22C13-12 0 0 0 0z" strokeWidth="1.8" />
        <circle className="fill-surface" cy="-22" r="4.6" />
      </g>
    </g>
  );
}

const HEART = "M12 20l-7-7a4.6 4.6 0 0 1 7-5.8A4.6 4.6 0 0 1 19 13z";

/** Туптящото сърце до „Днес се женят“ и до реда за бъдещето. */
export function HeartMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={cx("motion-beat shrink-0 fill-petal-heart", className)}>
      <path d={HEART} />
    </svg>
  );
}

/** Малък пейзаж с къщички и топлийка — не е карта на истинско място. */
export function PlacePicture({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 132 92" className={cx("block h-auto", className)}>
      <path className="fill-pad-peach" d="M0 0h132v92H0z" />
      <circle className="fill-spot-gold" cx="106" cy="20" r="10" />
      <path className="fill-spot-sage" d="M-6 66C10 30 30 28 46 58C58 26 82 24 96 56C108 38 124 40 140 62V92H-6z" />
      <path className="fill-leaf" d="M-6 74C20 58 44 62 66 66C92 70 112 58 140 64V92H-6z" />
      <path className="fill-spot-sky" d="M-6 82C24 72 50 88 80 80C104 74 120 82 140 78V94H-6z" />
      <House at="translate(16 72) scale(0.9)" roof="fill-petal-heart" />
      <House at="translate(34 72) scale(0.75)" roof="fill-spot-gold" />
      <House at="translate(98 70) scale(0.9)" roof="fill-spot-lilac" />
      <Pin at="translate(70 68) scale(1.25)" />
    </svg>
  );
}

function StepPicture({ blot, mirrored = false, children }: { blot: string; mirrored?: boolean; children: ReactNode }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="24 0 260 210" className="block h-auto w-full">
      <path
        className={blot}
        d="M36 96C30 40 86 14 150 18C214 8 276 38 272 100C284 158 236 198 168 192C104 204 42 170 36 96z"
        transform={mirrored ? "translate(306 0) scale(-1 1)" : undefined}
      />
      {children}
    </svg>
  );
}

// Външните групи с motion-… в трите картинки оживяват при посочване на прозореца (или при
// фокус): топлийката и лупата; етикетът с цената и кутията; сърцето и отметките.

/** „Търсите“: разгъната карта с градове и лупа. */
export function SearchPicture() {
  return (
    <StepPicture blot="fill-pad-sky">
      <path className="fill-surface stroke-icon" d="M52 62l62-18 62 18 62-18v112l-62 18-62-18-62 18z" {...LINE} />
      <path
        className="fill-spot-sky"
        d="M53.5 118C80 100 96 124 114 112S150 96 176 112S214 92 236.5 96V110C214 108 196 128 176 128S140 114 114 128S78 122 53.5 134z"
      />
      <path className="fill-leaf" d="M66 66l34-10v22l-34 10zM128 62l34 10v18l-34-8zM190 134l34-10v22l-34 10z" />
      <path className="stroke-petal-lilac" d="M114 44v112M176 62v112" strokeWidth="2" fill="none" />
      <path
        className="stroke-petal-heart"
        d="M72 154C92 138 100 146 122 140S146 98 164 88"
        fill="none"
        strokeWidth="2.8"
        strokeDasharray="1 7"
        strokeLinecap="round"
      />
      <House at="translate(66 152) scale(1.3)" roof="fill-petal-heart" />
      <House at="translate(128 86) scale(1.3)" roof="fill-spot-lilac" />
      <House at="translate(192 82) scale(1.2)" roof="fill-spot-gold" />
      <g className={cx("motion-hop", PIVOT)}>
        <Pin at="translate(168 90) scale(1.35)" />
      </g>
      <g className={cx("motion-wiggle", PIVOT)}>
        <g className={cx("motion-sway stroke-icon", PIVOT)} {...LINE}>
          <path d="M240 172l22 22" strokeWidth="9" />
          <circle className="fill-pad-sky" cx="218" cy="148" r="31" strokeWidth="4.5" />
          <path className="fill-surface" d="M200 162v-16l18-14 18 14v16z" />
          <path className="fill-petal-heart" d="M196 147l22-17 22 17z" />
          <path className="fill-spot-gold" d="M214 162v-9h8v9" />
        </g>
      </g>
    </StepPicture>
  );
}

/** „Разглеждате“: страница на фирма със снимка, етикет с цена и кутия. */
export function LookPicture() {
  return (
    <StepPicture blot="fill-pad-gold" mirrored>
      <g className="stroke-icon" {...LINE}>
        <rect className="fill-surface" x="58" y="34" width="180" height="138" rx="14" />
        <path className="fill-spot-rose" d="M58 58V48a14 14 0 0 1 14-14h152a14 14 0 0 1 14 14v10z" />
      </g>
      <path className="stroke-surface" d="M74 46h.01M86 46h.01M98 46h.01" strokeWidth="7" strokeLinecap="round" />
      <rect className="fill-pad-lilac" x="72" y="70" width="78" height="66" rx="9" />
      <path className="stroke-leaf-line" d="M110 134V106" strokeWidth="1.8" strokeLinecap="round" />
      <path
        className="fill-leaf stroke-leaf-line"
        d="M110 130c-3-9-14-13-23-6 7 8 16 9 23 6zM110 130c3-9 14-13 23-6-7 8-16 9-23 6z"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <RoseShape at="translate(96 102) scale(0.5)" />
      <RoseShape at="translate(124 102) rotate(30) scale(0.5)" tone="gold" />
      <RoseShape at="translate(110 90) rotate(60) scale(0.55)" />
      <path className="stroke-spot-lilac" d="M164 78h58M164 91h42" strokeWidth="5" strokeLinecap="round" />
      <path
        className="fill-spot-peach stroke-icon"
        d="M168 124s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z"
        strokeWidth="1.8"
      />
      <path className="stroke-line-strong" d="M182 115h40M104 152h40" strokeWidth="5" strokeLinecap="round" />
      <g className={cx("motion-wiggle", PIVOT)}>
        <g className={cx("motion-sway stroke-icon", PIVOT)} {...LINE}>
          <path className="fill-spot-gold" d="M196 138L222 124l38 22-20 36-40-22z" />
          <circle className="fill-surface" cx="213" cy="141" r="4.5" />
          <path className="fill-petal-heart stroke-none" d="M236 167l-9-13a6 6 0 0 1 10-4.5 6 6 0 0 1 9.5 5.5z" />
        </g>
      </g>
      <g className={cx("motion-hop stroke-icon", PIVOT)} {...LINE}>
        <path className="fill-surface" d="M44 146h52v40H44z" />
        <path className="fill-spot-lilac" d="M39 134h62v13H39z" />
        <path className="stroke-petal-heart" d="M70 134v52" strokeWidth="7" />
        <path className="fill-spot-rose" d="M70 133c-20 1-27-8-20-16 8-5 17 2 20 16zM70 133c20 1 27-8 20-16-8-5-17 2-20 16z" />
      </g>
    </StepPicture>
  );
}

const DAYS = [90, 110, 130, 150].flatMap((y) =>
  // Около средата е сърцето — там дни не се рисуват.
  [70, 93, 116, 139, 162].filter((x) => (y !== 110 && y !== 130) || x < 100 || x > 150).map((x) => `M${x} ${y}h.01`),
);

/** „Планирате“: календар с отбелязан ден, списък, гости и халки. */
export function PlanPicture() {
  return (
    <StepPicture blot="fill-pad-lilac">
      <g className="stroke-icon" {...LINE}>
        <rect className="fill-surface" x="50" y="42" width="132" height="124" rx="14" />
        <path className="fill-spot-lilac" d="M50 72V56a14 14 0 0 1 14-14h104a14 14 0 0 1 14 14v16z" />
        <path d="M80 34v16M116 34v16M152 34v16" />
      </g>
      <path className="stroke-pad-lilac" d={DAYS.join("")} strokeWidth="11" strokeLinecap="round" />
      <g className={cx("motion-pulse", PIVOT)}>
        <path
          className={cx("motion-beat fill-petal-heart stroke-icon", PIVOT)}
          d="M116 139l-17-17a10.5 10.5 0 0 1 17-13 10.5 10.5 0 0 1 17 13z"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </g>
      <g transform="rotate(6 206 132)" fill="none" {...LINE}>
        <path className="fill-surface stroke-icon" d="M168 86h76v92h-76z" />
        <path className="fill-spot-gold stroke-icon" d="M193 84h28v11h-28z" />
        <g className="motion-draw">
          <path className="stroke-success" d="M178 112l5 5 8-9M178 134l5 5 8-9" strokeWidth="3" />
        </g>
        <rect className="stroke-line-control" x="178" y="152" width="12" height="12" rx="3" strokeWidth="2" />
        <path className="stroke-line-strong" d="M200 114h34M200 136h26M200 158h32" strokeWidth="5" />
      </g>
      <g className="stroke-icon" {...LINE}>
        <path className="fill-spot-sage" d="M52 186v-4a13 13 0 0 1 26 0v4zM86 186v-4a13 13 0 0 1 26 0v4z" />
        <circle className="fill-pad-peach" cx="65" cy="160" r="8" />
        <circle className="fill-pad-peach" cx="99" cy="160" r="8" />
      </g>
      <g fill="none" strokeWidth="4">
        <circle className="stroke-brand-gold" cx="146" cy="180" r="13" />
        <circle className="stroke-icon" cx="164" cy="180" r="13" />
      </g>
    </StepPicture>
  );
}

/** Пунктираната пътека със сърца зад трите картинки — само на широк екран. */
export function StepsPath() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 1152 280"
      preserveAspectRatio="none"
      className="absolute inset-x-0 top-0 hidden h-[280px] w-full lg:block"
    >
      <path
        className="stroke-petal-heart"
        d="M-10 190C60 230 130 90 200 120S400 40 480 90 640 220 720 200 860 20 930 80 1090 170 1170 60"
        fill="none"
        strokeWidth="3"
        strokeDasharray="4 12"
        strokeLinecap="round"
      />
      <path className="fill-petal-heart" d={HEART} transform="translate(366 46) scale(1.1) rotate(-12 12 12)" />
      <path className="fill-petal-heart" d={HEART} transform="translate(772 116) scale(1.1) rotate(14 12 12)" />
    </svg>
  );
}

/** Същата пътека между две стъпки на телефон. */
export function StepTurn({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 190 44"
      className={cx("mx-auto block h-auto w-[190px] lg:hidden", flip && "-scale-x-100")}
    >
      <path
        className="stroke-petal-heart"
        d="M10 4C16 34 60 22 95 24S172 20 180 40"
        fill="none"
        strokeWidth="3"
        strokeDasharray="4 11"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Вълнистият край на розовия раздел: горе или долу. */
export function Wave({ bottom = false }: { bottom?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 1440 60"
      preserveAspectRatio="none"
      className={cx("block h-8 w-full fill-tint sm:h-[60px]", bottom ? "-mt-px" : "-mb-px")}
    >
      <path
        d={
          bottom
            ? "M0 0V26C160 58 360 60 560 34S920 2 1120 26 1350 56 1440 34V0z"
            : "M0 60V34C180 0 330 4 520 26S900 62 1100 34 1360 8 1440 24V60z"
        }
      />
    </svg>
  );
}
