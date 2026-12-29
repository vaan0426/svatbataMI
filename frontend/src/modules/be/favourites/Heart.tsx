"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useActionState, useEffect, useRef, useState, useTransition } from "react";

import { t } from "@/i18n";
import type { FavouriteMark } from "@/lib/api/favourites";
import { favouriteHref, favouritesPath, routes, searchResultId, signInHref } from "@/lib/routes";
import { cx } from "@/ui";

import { useCarried } from "../inquiries/CarriedLinks";
import { withCarried } from "../inquiries/searchHrefs";

import { heartAction } from "./actions";
import { HeartSign } from "./HeartSign";
import { useHeartsPromise } from "./HeartsProvider";
import type { HeartsState, HeartState } from "./state";

// Сърцето при една фирма — в картата от търсенето, в балончето на картата там и на страницата ѝ. Трябват му само номерът
// и името; кой гледа и кои са любимите му, идва от HeartsProvider. Без доставчик — нищо.

const PILL = "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-1 text-left text-14 font-bold";
const PRESSABLE = "motion-nudge cursor-pointer no-underline aria-disabled:cursor-progress aria-disabled:opacity-60";
const look = (on: boolean) => cx(PILL, on ? "border-main bg-tint text-main" : "border-line-strong bg-surface text-main");

export function Heart({
  firm,
  name,
  warnShared = false,
}: {
  firm: number;
  name: string;
  /**
   * До сърцето стои бутон за запитване (страницата на фирмата): при скрит любим и без задача
   * в адреса се казва, че запитването оттам ще се вижда и от двамата. Пробният профил няма
   * такъв бутон и изречението не излиза.
   */
  warnShared?: boolean;
}) {
  const hearts = useHeartsPromise();
  if (!hearts) return null;
  return (
    // Празно място с размера на сърцето, за да не подскача картата.
    <Suspense fallback={<span aria-hidden="true" className="block min-h-11" />}>
      <HeartFor hearts={hearts} firm={firm} name={name} warnShared={warnShared} />
    </Suspense>
  );
}

/** Кой ред на „Любими“ да отвори връзката: този с бележката, иначе първият. */
const rowToOpen = (marks: FavouriteMark[]): FavouriteMark => marks.find((mark) => mark.has_note) ?? marks[0]!;

function Words({ on, onlyYou, name }: { on: boolean; onlyYou: boolean; name: string }) {
  return (
    <span>
      {on ? t("favourites.heart.on") : t("favourites.heart.add")}
      {onlyYou ? ` \u00b7 ${t("favourites.heart.onlyYou")}` : null}
      <span className="sr-only">: {name}</span>
    </span>
  );
}

function HeartFor({
  hearts,
  firm,
  name,
  warnShared,
}: {
  hearts: Promise<HeartsState>;
  firm: number;
  name: string;
  warnShared: boolean;
}) {
  const state = use(hearts);
  const carried = useCarried();
  // Редът, който сървърът не е махнал заради нова бележка. Стои тук, а не в бутона: след
  // опресняването на мястото на бутона идва връзка.
  const [noted, setNoted] = useState<number | null>(null);
  if (state.mode === "none") return null;
  if (state.mode === "visitor") return <SignInHeart firm={firm} name={name} />;
  if (state.mode === "noWedding") {
    return (
      <Link href={favouritesPath} prefetch={false} className={cx(look(false), PRESSABLE, "self-start")}>
        <HeartSign filled={false} />
        <Words on={false} onlyYou={false} name={name} />
      </Link>
    );
  }
  const mine = state.marks.filter((mark) => mark.business === firm);
  const onlyYou = mine.length > 0 && mine.every((mark) => mark.is_private);
  if (state.mode === "demo") {
    // Пробният профил само гледа: знакът е при неговите любими. Без рамка — да не прилича на бутон.
    if (mine.length === 0) return null;
    return (
      <p className="inline-flex min-h-11 items-center gap-2 self-start text-14 font-bold text-main">
        <HeartSign filled />
        <Words on onlyYou={onlyYou} name={name} />
      </p>
    );
  }
  const toRow = (row: number) => favouriteHref(row, withCarried(favouritesPath, carried));
  const refused = noted !== null && mine.some((mark) => mark.id === noted) ? noted : null;
  // С бележка или с два реда натискането не трие нищо — води към реда в „Любими“.
  return (
    <div className="flex flex-col items-start gap-1 self-start">
      {mine.length > 1 || mine[0]?.has_note ? (
        <Link href={toRow(rowToOpen(mine).id)} prefetch={false} className={cx(look(true), PRESSABLE, "self-start")}>
          <HeartSign filled />
          <Words on onlyYou={onlyYou} name={name} />
        </Link>
      ) : (
        <HeartButton wedding={state.wedding} firm={firm} name={name} mark={mine[0]} onNoted={setNoted} />
      )}
      {refused !== null ? <Noted href={toRow(refused)} name={name} /> : null}
      {warnShared && onlyYou && carried.task === null ? (
        <p className="max-w-md text-13 font-semibold">{t("favourites.heart.hiddenSend")}</p>
      ) : null}
    </div>
  );
}

/** „Не я махнахме“: връзката взима фокуса, защото натиснатият бутон изчезва. */
function Noted({ href, name }: { href: string; name: string }) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => link.current?.focus({ preventScroll: true }), []);
  return (
    <div role="alert" className="flex max-w-md flex-col items-start gap-1 text-14">
      <p className="font-semibold">{t("errors.favouriteHasNote")}</p>
      <Link ref={link} href={href} prefetch={false} className="inline-flex min-h-11 items-center font-bold text-link underline">
        {t("favourites.heart.openRow")}
        <span className="sr-only">: {name}</span>
      </Link>
    </div>
  );
}

function HeartButton({
  wedding,
  firm,
  name,
  mark,
  onNoted,
}: {
  wedding: number;
  firm: number;
  name: string;
  mark?: FavouriteMark;
  onNoted: (row: number) => void;
}) {
  const [state, action, sending] = useActionState(heartAction, {} as HeartState);
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  // Опресняването е оттук, а не от действието: refresh() в действието връща страницата най-горе,
  // когато адресът вече носи избраните фирми (?izbrani=). router.refresh() не мърда екрана и
  // пак изхвърля пазените страници, за да не покаже „назад“ старо сърце.
  const refreshed = useRef(state);
  useEffect(() => {
    // Всеки отговор опреснява веднъж. Отказът заради бележка също: марките са остарели.
    if ((!state.ok && state.noted === undefined) || refreshed.current === state) return;
    refreshed.current = state;
    if (state.noted !== undefined) onNoted(state.noted);
    startRefresh(() => {
      // Отметките за запитване сменят адреса без сървъра. Тогава само refresh() прави рутера да
      // смята, че е на нова страница, и качва екрана най-горе — първо му казваме къде сме.
      router.replace(`${window.location.pathname}${window.location.search}`, { scroll: false });
      router.refresh();
    });
  }, [state, router, onNoted]);
  const pending = sending || refreshing;
  const { task } = useCarried();
  const on = mark !== undefined;
  // Задачата от адреса отива с добавянето: от скрита задача сърцето прави скрит любим.
  return (
    <form action={action} className="flex flex-col items-start gap-1 self-start">
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="business" value={firm} />
      {mark ? <input type="hidden" name="favourite" value={mark.id} /> : null}
      {!mark && task !== null ? <input type="hidden" name="task" value={task} /> : null}
      <button
        type="submit"
        aria-pressed={on}
        aria-busy={pending || undefined}
        // Не disabled: изключен бутон губи фокуса на клавиатурата.
        aria-disabled={pending || undefined}
        onClick={pending ? (event) => event.preventDefault() : undefined}
        className={cx(look(on), PRESSABLE)}
      >
        <HeartSign filled={on} />
        <Words on={on} onlyYou={mark?.is_private ?? false} name={name} />
      </button>
      {state.message && !state.ok ? (
        <p role="alert" className="text-14 font-semibold text-error">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

/** Без вход: към входа и обратно при същата фирма, с филтрите и избора от адреса. */
function SignInHeart({ firm, name }: { firm: number; name: string }) {
  const pathname = usePathname();
  const query = useSearchParams()?.toString();
  const anchor = pathname === routes.search ? `#${searchResultId(firm)}` : "";
  const here = `${pathname}${query ? `?${query}` : ""}${anchor}`;
  return (
    <Link href={signInHref(here)} prefetch={false} className={cx(look(false), PRESSABLE, "self-start")}>
      <HeartSign filled={false} />
      <span>
        {t("favourites.heart.add")}
        <span className="font-semibold text-muted">{` \u00b7 ${t("favourites.heart.afterSignIn")}`}</span>
        <span className="sr-only">: {name}</span>
      </span>
    </Link>
  );
}
