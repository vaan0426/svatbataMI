import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { cx, KindIcon } from "@/ui";

import { LABEL_SHIFT, type LabelSpot } from "./labels";
import type { PlacedFirm } from "./points";

// Значките върху картата: кръгче на град с броя фирми, кръгче на близки фирми и игла на една
// фирма. И трите са истински бутони — стигат се с клавиатурата и имат пълно име за екранните четци.

/** Размери в пиксели — по тях се раздалечават значките и се слага балончето. */
export const PIN_HEIGHT = 52;
export const PIN_SPACING = 46;
/** На тясна карта (телефон) кръгчетата на градовете са по-малки и стоят по-близо. */
export const NARROW_STAGE = 480;
export const townSpacing = (width: number): number => (width < NARROW_STAGE ? 40 : 48);
/** Радиусът на кръгчето (size-10 на телефон, size-11 по-широко). */
export const townRadius = (width: number): number => (width < NARROW_STAGE ? 20 : 22);

const circle =
  "motion-nudge grid size-10 cursor-pointer place-items-center rounded-full border-2 border-main bg-surface font-sans text-16 font-extrabold text-ink shadow-float sm:size-11";

/** „Ресторант „Липите“, Пловдив“; примерната фирма го казва и тук. */
export function firmLabel(firm: Pick<PlacedFirm, "kind" | "name" | "is_demo">, town: string): string {
  const label = `${t(`map.one.${firm.kind}`)} ${firm.name}, ${town}`;
  return firm.is_demo ? t("map.pinDemo", { name: label }) : label;
}

export function TownMark({
  slug,
  name,
  count,
  label,
  onChoose,
}: {
  slug: string;
  name: string;
  count: number;
  label: LabelSpot;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      data-map-target={`circle-${slug}`}
      aria-label={tn("map.townMark", count, { town: name })}
      onClick={onChoose}
      className={cx(circle, "relative")}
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

/** Няколко близки фирми: броят им; натискането приближава, докато се разделят. */
export function GroupMark({ firms, onChoose }: { firms: readonly number[]; onChoose: () => void }) {
  return (
    <button
      type="button"
      aria-label={tn("map.group", firms.length)}
      onClick={onChoose}
      data-map-target="group"
      data-map-firms={firms.join(" ")}
      className={circle}
    >
      {firms.length}
    </button>
  );
}

/** Кутията на иглата: долният ѝ край стои на мястото. */
export const PIN_BOX = "flex h-13 w-11 flex-col items-center";

/** Самата игла — за бутона на голямата карта и за картите с една точка. */
export function PinShape({ demo = false, open = false, children }: { demo?: boolean; open?: boolean; children: ReactNode }) {
  // Примерната фирма е с прекъсната рамка: мястото ѝ е измислено.
  const edge = demo ? "border-dashed" : "border-solid";
  return (
    <>
      <span
        data-demo={demo || undefined}
        className={cx(
          "grid size-11 place-items-center rounded-full bg-surface shadow-float",
          edge,
          open ? "border-[3px] border-main" : demo ? "border-2 border-line-control" : "border border-line-strong",
        )}
      >
        {children}
      </span>
      <span
        aria-hidden="true"
        className={cx("-mt-[7px] size-3 rotate-45 border-b border-r bg-surface", open ? "border-main" : "border-line-strong")}
      />
    </>
  );
}

export function FirmPin({
  firm,
  town,
  open,
  onChoose,
}: {
  firm: PlacedFirm;
  town: string;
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
      className={cx("motion-host cursor-pointer rounded-full", PIN_BOX)}
    >
      <PinShape demo={firm.is_demo} open={open}>
        <KindIcon kind={firm.kind} size="xs" />
      </PinShape>
    </button>
  );
}
