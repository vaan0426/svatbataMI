import { t, tn } from "@/i18n";
import { firmHref } from "@/lib/routes";
import { cx, KindIcon } from "@/ui";

import type { PlacedFirm, PlacedTown } from "./points";

// Списъците под картата — пътят, който работи и без нея: градовете с броя фирми, а за избран
// град всичките му фирми. Докато страницата не е оживяла (или без JavaScript), редовете са
// обикновени връзки; после са бутони, които местят картата.

const row =
  "motion-nudge flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-surface py-1 pr-4 text-left text-14 font-semibold no-underline";

export function TownRows({
  towns,
  live,
  hrefFor,
  onChoose,
}: {
  towns: ReadonlyArray<{ town: PlacedTown; count: number }>;
  live: boolean;
  hrefFor: (slug: string) => string;
  onChoose: (slug: string) => void;
}) {
  return (
    <ul className="flex flex-wrap gap-2">
      {towns.map(({ town, count }) => {
        const content = (
          <>
            <span className="[overflow-wrap:anywhere]">{town.name}</span>
            <span aria-hidden="true" className="rounded-full bg-tint px-2 text-13 font-extrabold">
              {count}
            </span>
          </>
        );
        const props = {
          "data-map-target": `town-${town.slug}`,
          "aria-label": tn("map.townRow", count, { town: town.name }),
          className: cx(row, "border border-line-strong pl-4 text-ink"),
        };
        return (
          <li key={town.slug}>
            {live ? (
              <button type="button" {...props} onClick={() => onChoose(town.slug)}>
                {content}
              </button>
            ) : (
              <a href={hrefFor(town.slug)} {...props}>
                {content}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function FirmRows({
  firms,
  live,
  openId,
  noteFor,
  onChoose,
}: {
  firms: readonly PlacedFirm[];
  live: boolean;
  openId: number | null;
  /** Бележката под името: без точно място или далеч от центъра. */
  noteFor: (firm: PlacedFirm) => string | null;
  onChoose: (id: number) => void;
}) {
  return (
    <ul className="flex flex-wrap gap-2">
      {firms.map((firm) => {
        const note = noteFor(firm);
        const content = (
          <>
            <KindIcon kind={firm.kind} size="xs" />
            <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
              <span>{firm.name}</span>
              {note ? <span className="text-12 font-normal text-muted">{note}</span> : null}
            </span>
          </>
        );
        const props = {
          "data-map-target": `row-${firm.id}`,
          // Видът идва с думи (знакът му е само рисунка), а бележката — след запетая.
          "aria-label": [`${t(`map.one.${firm.kind}`)} ${firm.name}`, note].filter(Boolean).join(", "),
          className: cx(row, "pl-2", openId === firm.id ? "border-2 border-main text-main" : "border border-line-strong text-ink"),
        };
        return (
          <li key={firm.id}>
            {live ? (
              <button
                type="button"
                {...props}
                aria-haspopup="dialog"
                aria-expanded={openId === firm.id}
                onClick={() => onChoose(firm.id)}
              >
                {content}
              </button>
            ) : (
              <a href={firmHref(firm.id)} {...props}>
                {content}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
