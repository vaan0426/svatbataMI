import { t, tn } from "@/i18n";
import { cx, KindIcon } from "@/ui";

import { LABEL_SHIFT, type LabelSpot } from "./labels";
import type { PlacedFirm } from "./points";
import type { Point } from "./project";
import type { Size } from "./view";

// Значките върху рисунката: кръгче на град с броя фирми и игла на една фирма. И двете са
// истински бутони — стигат се с клавиатурата и имат пълно име за екранните четци.

/** Размери в пиксели — по тях се раздалечават значките и се слага балончето. */
export const PIN_HEIGHT = 52;
export const PIN_SPACING = 46;
/** Иглата се мести най-много два кръга от мястото си: по-нататък е вече друго място на картата. */
export const PIN_RINGS = 2;
/** На тясна сцена (телефон) кръгчетата на градовете са по-малки и стоят по-близо. */
export const NARROW_STAGE = 480;
export const townSpacing = (stage: Size): number => (stage.width < NARROW_STAGE ? 40 : 48);
/** Радиусът на кръгчето (size-10 на телефон, size-11 по-широко). */
export const townRadius = (stage: Size): number => (stage.width < NARROW_STAGE ? 20 : 22);

/** Дали някоя игла (връхчетата ѝ са tips) покрива надписа за центъра на града в тази точка. */
export function coversCentre(tips: Iterable<Point>, centre: Point): boolean {
  return [...tips].some((tip) => Math.abs(tip.x - centre.x) < 84 && tip.y > centre.y - 6 && tip.y < centre.y + PIN_HEIGHT + 22);
}

const at = (point: Point, stage: Size) => ({
  left: `${(point.x / stage.width) * 100}%`,
  top: `${(point.y / stage.height) * 100}%`,
});

/** „Ресторант „Липите“, Пловдив“. */
export function firmLabel(firm: PlacedFirm, town: string): string {
  return `${t(`map.one.${firm.kind}`)} ${firm.name}, ${town}`;
}

export function TownMark({
  slug,
  name,
  count,
  point,
  stage,
  label,
  onChoose,
}: {
  slug: string;
  name: string;
  count: number;
  point: Point;
  stage: Size;
  label: LabelSpot;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      data-map-target={`town-${slug}`}
      aria-label={tn("map.townMark", count, { town: name })}
      onClick={onChoose}
      style={at(point, stage)}
      className="motion-nudge absolute grid size-10 -translate-x-1/2 -translate-y-1/2 sm:size-11 cursor-pointer place-items-center rounded-full border-2 border-main bg-surface text-16 font-extrabold text-ink shadow-float"
    >
      {count}
      <span
        style={{ marginLeft: label.shift * LABEL_SHIFT }}
        className={cx(
          "pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-chip bg-surface px-1.5 text-12 font-bold leading-tight text-ink shadow-card",
          label.above ? "bottom-full" : "top-full",
          label.wrap ? "w-min text-center" : "whitespace-nowrap",
        )}
      >
        {name}
      </span>
    </button>
  );
}

export function FirmPin({
  firm,
  town,
  point,
  stage,
  open,
  onChoose,
}: {
  firm: PlacedFirm;
  town: string;
  /** Връхчето на иглата. */
  point: Point;
  stage: Size;
  open: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      data-map-target={`firm-${firm.id}`}
      aria-label={firmLabel(firm, town)}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={firm.name}
      onClick={onChoose}
      style={at(point, stage)}
      className={cx(
        "motion-host absolute flex h-13 w-11 -translate-x-1/2 -translate-y-full cursor-pointer flex-col items-center rounded-full",
        open && "z-10",
      )}
    >
      <span
        className={cx(
          "grid size-11 place-items-center rounded-full bg-surface shadow-float",
          open ? "border-[3px] border-main" : "border border-line-strong",
        )}
      >
        <KindIcon kind={firm.kind} size="xs" />
      </span>
      <span
        aria-hidden="true"
        className={cx("-mt-[7px] size-3 rotate-45 border-b border-r bg-surface", open ? "border-main" : "border-line-strong")}
      />
    </button>
  );
}
