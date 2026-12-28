import { cx } from "./cx";

// Нарисуваните рози, клонки и пъпки от образеца — само украса (aria-hidden), без файлове
// с картинки. Цветовете са от знаците petal-…, leaf-… и spot-… в globals.css.

const OUTER = "M0 2C-15-2-24-18-17-28C-12-35-5-33 0-31C5-33 13-35 18-28C24-17 14-2 0 2z";
const INNER = "M-2 3C-15 0-18-12-13-19C-7-25 8-25 13-18C17-10 12 0-2 3z";
const LEAF = "M0 0C5-12 21-16 34-5C23 7 8 8 0 0zM0 0C10-3 20-6 28-5";
const STEM = { fill: "none", className: "stroke-leaf-line", strokeWidth: 1.8, strokeLinecap: "round" } as const;

export type RoseTone = "rose" | "gold" | "lilac";

const roseTones: Record<RoseTone, { outer: string; inner: string; heart: string }> = {
  rose: { outer: "fill-petal-light", inner: "fill-spot-rose", heart: "fill-petal-deep" },
  gold: { outer: "fill-pad-gold", inner: "fill-petal-gold", heart: "fill-spot-gold" },
  lilac: { outer: "fill-pad-lilac", inner: "fill-petal-lilac", heart: "fill-spot-lilac" },
};

/** Розата като част от по-голяма рисунка (вътре в <svg>); at е transform в мярката на рисунката. */
export function RoseShape({ at, tone = "rose" }: { at?: string; tone?: RoseTone }) {
  const color = roseTones[tone];
  return (
    <g transform={at} className="stroke-petal-line" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      {[180, 108, 252, 36, 324].map((angle) => (
        <path key={angle} d={OUTER} transform={`rotate(${angle})`} className={color.outer} />
      ))}
      {[0, 120, 240].map((angle) => (
        <path key={angle} d={INNER} transform={`rotate(${angle})`} className={color.inner} />
      ))}
      <circle r="9.5" className={color.heart} />
      <path d="M-5 3C-7-4 0-8 4-4C7 0 3 5-1 3C-3 1-1-2 1-1" fill="none" />
    </g>
  );
}

function Bud({ at }: { at: string }) {
  return (
    <g transform={at} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M0 0C-12-5-12-20 0-27C12-20 12-5 0 0z" className="fill-spot-rose stroke-petal-line" />
      <path d="M-3-2C-5-10 1-18 5-21" fill="none" className="stroke-petal-line" />
      <path d="M0 2C-8 0-10-6-9-11C-4-9-1-5 0 0C1-5 4-9 9-11C10-6 8 0 0 2z" className="fill-leaf stroke-leaf-line" />
    </g>
  );
}

type LeafAt = readonly [x: number, y: number, angle: number, scale: number];

/** Листа по клонка — през едно по-светло. */
function Leaves({ at }: { at: readonly LeafAt[] }) {
  return at.map(([x, y, angle, scale], index) => (
    <path
      key={`${x}-${y}`}
      d={LEAF}
      transform={`translate(${x} ${y}) rotate(${angle}) scale(${scale})`}
      className={cx("stroke-leaf-line", index % 2 === 0 ? "fill-leaf-light" : "fill-leaf")}
      strokeWidth="1.4"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  ));
}

/** Една роза. */
export function Rose({ tone = "rose", className = "size-16" }: { tone?: RoseTone; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="-36 -36 72 72" className={className}>
      <RoseShape tone={tone} />
    </svg>
  );
}

/** Легнала клонка с роза — до заглавие, между раздели, в долната лента. */
export function RoseSprig({ className = "h-auto w-60" }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 212 52" className={className}>
      <path d="M4 26C60 4 110 44 196 16" {...STEM} />
      <Leaves at={[[17, 22, -55, 0.61], [44, 19, 42, 0.58], [111, 26, -38, 0.52], [144, 26, 39, 0.5], [178, 21, -55, 0.48]]} />
      <RoseShape at="translate(92 24) rotate(10) scale(0.62)" />
      <Bud at="translate(196 16) rotate(72) scale(0.55)" />
    </svg>
  );
}

/** Висок стрък с роза и пъпки — отстрани на голямо заглавие. flip го обръща надясно. */
export function RoseBranch({ flip = false, className = "h-auto w-[206px]" }: { flip?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={cx("block", flip && "-scale-x-100", className)}>
      <svg focusable="false" viewBox="-6 0 206 286" className="motion-lean block h-auto w-full origin-[10%_98%]">
        <path d="M30 276C20 190 70 120 120 78" {...STEM} />
        <Leaves at={[[29, 246, -130, 1.02], [36, 203, -33, 0.97], [50, 165, -106, 0.92], [71, 130, -12, 0.88], [93, 103, -89, 0.83]]} />
        <path d="M44 196C80 176 120 172 158 176" {...STEM} />
        <Leaves at={[[83, 181, -56, 0.73], [114, 175, 37, 0.68]]} />
        <Bud at="translate(162 176) rotate(95) scale(0.95)" />
        <RoseShape at="translate(128 66) rotate(-12) scale(1.25)" />
        <path d="M36 178C32 168 28 160 26 152" {...STEM} />
        <Bud at="translate(26 150) rotate(-28) scale(0.8)" />
      </svg>
    </span>
  );
}

/** Букет от три рози за долния десен ъгъл на карта (картата е relative overflow-hidden). */
export function RoseCorner({ className = "absolute -bottom-2 -right-2 h-auto w-[236px]" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cx("pointer-events-none block", className)}>
      <svg focusable="false" viewBox="0 0 236 192" className="motion-lean block h-auto w-full origin-bottom-right">
        <path d="M226 186C170 170 90 176 30 150" {...STEM} />
        <Leaves at={[[190, 179, -214, 0.9], [146, 173, -132, 0.85], [105, 169, -214, 0.8], [58, 160, -123, 0.75]]} />
        <path d="M226 186C206 130 212 80 196 30" {...STEM} />
        <Leaves at={[[215, 145, -143, 0.89], [210, 106, -55, 0.83], [205, 68, -141, 0.77]]} />
        <Bud at="translate(28 149) rotate(-70) scale(0.8)" />
        <Bud at="translate(195 30) rotate(-8) scale(0.8)" />
        <RoseShape at="translate(186 142) rotate(8) scale(1.35)" />
        <RoseShape at="translate(118 164) rotate(40) scale(0.85)" tone="gold" />
        <RoseShape at="translate(204 88) rotate(-20) scale(0.7)" tone="lilac" />
      </svg>
    </span>
  );
}
