"use client";

import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";

import { t, tn } from "@/i18n";
import { categoryLabel } from "@/lib/categories";
import {
  CHOICE_PARAM,
  INQUIRY_TASK_PARAM,
  newInquiryHref,
  SEARCH_BACK_PARAM,
  searchHref,
  withSearchBack,
  type SearchFilters,
} from "@/lib/routes";
import { Button, ButtonLink, Checkbox, ErrorState, Pagination, type ButtonProps } from "@/ui";

import { useCarried } from "./CarriedLinks";
import { choiceBlock, EMPTY_CHOICE, formatChoice, parseChoice, toggleChoice, type FirmChoice } from "./choice";
import { withCarried } from "./searchHrefs";

// Изборът на няколко фирми в резултатите от търсенето. Изборът стои само в адреса на
// посетителя (?izbrani=venue.12.15) — нищо за него не се пази на сървъра и не влиза в
// пазените отговори. Отметката сменя адреса на място, без ново търсене.

const REASON_ID = "izbor-prichina";

function useChoice(): FirmChoice {
  return parseChoice(useSearchParams()?.get(CHOICE_PARAM));
}

/** Преди да тръгне JavaScript отметките стоят изключени — иначе биха се правили, че работят. */
function useReady(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/** Сменя избора според адреса в момента — две бързи натискания не се губят. */
function writeChoice(change: (choice: FirmChoice) => FirmChoice): void {
  const url = new URL(window.location.href);
  const value = formatChoice(change(parseChoice(url.searchParams.get(CHOICE_PARAM))));
  if (value) url.searchParams.set(CHOICE_PARAM, value);
  else url.searchParams.delete(CHOICE_PARAM);
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

export function ChoiceCheckbox({ id, kind, name, max }: { id: number; kind: string; name: string; max: number }) {
  const choice = useChoice();
  const ready = useReady();
  const blocked = choiceBlock(choice, id, kind, max) !== null;
  return (
    <Checkbox
      label={
        <>
          {t("inquiries.choice.check")}
          <span className="sr-only">: {name}</span>
        </>
      }
      checked={choice.ids.includes(id)}
      disabled={!ready || blocked}
      aria-describedby={blocked ? REASON_ID : undefined}
      onChange={() => writeChoice((current) => toggleChoice(current, id, kind, max))}
      className={blocked ? "scroll-mb-40 text-muted" : "scroll-mb-40 font-semibold"}
    />
  );
}

/** Лентата долу: колко са избрани, защо не може повече и пътят към запитването. */
export function ChoiceBar({ max, kindsShown }: { max: number; kindsShown: readonly string[] }) {
  const choice = useChoice();
  const { task } = useCarried();
  const count = choice.ids.length;
  if (count === 0 || !choice.kind) return null;
  // Двете причини могат да са заедно: пълен избор и фирма от друг вид в резултатите.
  const reasons: string[] = [];
  if (count > max) reasons.push(tn("inquiries.choice.tooMany", max));
  else if (count === max) reasons.push(tn("inquiries.choice.full", max));
  if (kindsShown.some((kind) => kind !== choice.kind)) reasons.push(t("inquiries.choice.sameKind"));
  return (
    <div
      role="region"
      aria-label={t("inquiries.choice.label")}
      // На телефон: бройката и „Изчистете“ на един ред, бутонът под тях — лентата да е ниска.
      className="sticky bottom-2 z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-panel border border-line-strong bg-surface p-3 shadow-float sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-4 sm:px-5"
    >
      <p className="col-start-1 row-start-1 text-16 font-bold" aria-live="polite">
        {t("inquiries.choice.count", { count })} {"\u00b7"} {categoryLabel(choice.kind)}
      </p>
      {reasons.length > 0 ? (
        <p id={REASON_ID} className="col-span-2 text-13 text-muted sm:col-span-1 sm:col-start-1 sm:row-start-2">
          {reasons.join(" ")}
        </p>
      ) : null}
      <Button
        variant="link"
        className="col-start-2 row-start-1 text-14 sm:row-span-2"
        onClick={() => writeChoice(() => EMPTY_CHOICE)}
      >
        {t("inquiries.choice.clear")}
      </Button>
      <ButtonLink
        href={newInquiryHref(choice.ids, task)}
        prefetch={false}
        variant="accent"
        className="col-span-2 sm:col-span-1 sm:col-start-3 sm:row-span-2 sm:row-start-1"
      >
        {t("inquiries.send")}
      </ButtonLink>
    </div>
  );
}

/** The search opened from a task says so; the name of the task is not in the address. */
export function TaskSearchNote() {
  const { task } = useCarried();
  return task === null ? null : <p className="text-14 font-semibold">{t("inquiries.choice.forTask")}</p>;
}

/** Страниците на резултатите, с избора в адреса. */
export function ChoicePagination({
  filters,
  page,
  totalPages,
  className,
}: {
  filters: SearchFilters;
  page: number;
  totalPages: number;
  className?: string;
}) {
  const carried = useCarried();
  return (
    <Pagination
      page={page}
      totalPages={totalPages}
      hrefFor={(next) => withCarried(searchHref({ ...filters, page: next }), carried)}
      className={className}
    />
  );
}

/** Изборът и задачата преживяват и ново търсене с формата на филтрите. */
export function ChoiceField() {
  const { choice, task } = useCarried();
  return (
    <>
      {choice ? <input type="hidden" name={CHOICE_PARAM} value={choice} /> : null}
      {task !== null ? <input type="hidden" name={INQUIRY_TASK_PARAM} value={task} /> : null}
    </>
  );
}

/** Връзка към търсенето, която не изхвърля избора („Изчистете филтрите“). */
export function ChoiceKeepingLink({
  href,
  variant,
  size,
  children,
}: {
  href: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  children: string;
}) {
  const carried = useCarried();
  return (
    <ButtonLink href={withCarried(href, carried)} variant={variant} size={size}>
      {children}
    </ButtonLink>
  );
}

/** A failed load in the search or on a firm page: "try again" keeps what the address carries. */
export function ChoiceKeepingError({ retryHref, children }: { retryHref: string; children: string }) {
  const carried = useCarried();
  const from = useSearchParams()?.get(SEARCH_BACK_PARAM);
  return <ErrorState retryHref={withSearchBack(withCarried(retryHref, carried), from)}>{children}</ErrorState>;
}
