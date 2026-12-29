import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { routes, setupPath } from "@/lib/routes";
import { Button, cx, Field, Input, Select, Skeleton } from "@/ui";

import { VENUE_KIND } from "../search/filters";

// Краткият вариант на картата „Започнете със своята сватба“: къде, дата и гости, и златният
// бутон към ресторантите в търсенето. Обикновена форма с GET към /tarsene, която нищо не
// записва — вижда се, когато сървърът не отговаря и не знаем кой гледа, и без JavaScript.
// Посетителят вижда пълната карта (SetupCard), а върналият се — отговорите си (DraftBrief);
// кое от тях стои на това място, решава HomePanel. Тук са и общите части на картите.
// Имената на полетата са тези на търсенето (city, free_on, seats, category); празно поле
// търсенето приема за липсващо, а сгрешен брой гости обяснява под своето поле там.
// Подрежда се по собствената си широчина (@container): в тясна колона полетата са едно под
// друго, до снимките — по две, в ден с двойка — на един ред.
// Без JavaScript формата от потока остава скрита и сивата карта не се сменя, затова в нея има
// своя форма в <noscript> — без град, защото списъкът с градовете идва с потока. (Самата
// страница на търсенето засега се показва само с JavaScript — заради loading.tsx.)

/** Котвата на заглавието на картата на началната страница. */
export const SETUP_TITLE_ID = "home-search";

// Подсказките са под полетата (order-last), за да стоят етикетите и самите полета на една
// линия и златният бутон да е на първия екран. Гостите са текстово поле с цифрова
// клавиатура: сгрешеното стига до търсенето и то го обяснява.
const row = "grid items-start gap-x-3 gap-y-3 @min-[400px]:grid-cols-2";
// Един ред едва от 900 px: при по-тясна карта градът („Велико Търново“) се реже в полето си.
const threeFields = "@min-[900px]:grid-cols-[1fr_1fr_1fr_auto]";
const twoFields = "@min-[900px]:grid-cols-[1fr_1fr_auto]";
const hintBelow = "[&>p]:order-last";
/** При две полета бутонът е сам на своя ред, докато тримата не се поберат един до друг. */
const ownRow = "@min-[400px]:col-span-2 @min-[900px]:col-span-1";
/** При три полета гостите и бутонът са на свои редове, докато надписът на бутона не се побере на един ред до полето. */
const ownRowWhenNarrow = "@min-[400px]:col-span-2 @min-[480px]:col-span-1";

/**
 * Мястото на бутона в реда: празен ред с височината на етикет го слага на линията на полетата,
 * когато е до тях (на телефон е под тях и празен ред не трябва).
 */
function BesideFields({ beside, className, children }: { beside: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <span aria-hidden="true" className={cx("invisible hidden text-13 font-bold", beside)}>
        {"\u00a0"}
      </span>
      {children}
    </div>
  );
}

/** Бялата карта горе на началната страница — и за формата, и за картата на влезлия. */
export function Plate({ children }: { children: ReactNode }) {
  return <div className="@container rounded-tile bg-surface p-5 shadow-float sm:px-6">{children}</div>;
}

export function PlateTitle({ id, as: Heading = "h2" }: { id: string; as?: "h2" | "h3" }) {
  return (
    <div className="flex flex-col gap-0.5 pb-3">
      <Heading id={id} className="font-display text-21 font-semibold text-main">
        {t("home.setup.title")}
      </Heading>
      <p className="text-14 text-muted">{t("home.setup.lead")}</p>
    </div>
  );
}

export const directClasses = "inline-flex min-h-11 items-center text-14 font-bold text-link underline";

// Пълната карта: мрежата на въпросите (и в сивата карта, за да не подскача страницата).
export const cardGrid = "grid items-start gap-3 @min-[400px]:grid-cols-2 @min-[800px]:grid-cols-4";
/** Цял ред от мрежата на пълната карта. */
export const cardRow = "@min-[400px]:col-span-2 @min-[800px]:col-span-4";

/** Долу в пълната карта: какво не отсява, къде се пазят отговорите и тихата връзка към търсенето. */
export function CardFoot({ sample = false }: { sample?: boolean }) {
  return (
    <div className="flex flex-col pt-3">
      <p className="text-13 text-muted">{t("setup.cardNote")}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="text-13 text-muted">
          {t("setup.kept")}{" "}
          {sample ? (
            <span className="underline">{t("nav.privacy")}</span>
          ) : (
            <Link href={routes.privacy} className="underline">
              {t("nav.privacy")}
            </Link>
          )}
        </p>
        {sample ? (
          <span className={directClasses}>{t("home.setup.direct")}</span>
        ) : (
          <Link href={routes.search} className={cx(directClasses, "hover:text-link-hover")}>
            {t("home.setup.direct")}
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * Редът с полетата и златният бутон. withTown=false е за картата без JavaScript: списъкът с
 * градовете още не е дошъл и полето за град го няма. Бутонът е с по-малък отстъп отстрани
 * (px-4!), за да остане надписът му на един ред и в половин колона, и на 320 px.
 */
function FieldsRow({
  cities,
  withVenues,
  withTown = true,
}: {
  cities: readonly City[] | null;
  withVenues: boolean;
  withTown?: boolean;
}) {
  const three = withTown && withVenues;
  return (
    <>
      <div className={cx(row, three ? threeFields : twoFields)}>
        {withTown ? (
          <Field
            label={t("home.setup.city")}
            hint={cities === null ? t("home.setup.citiesMissing") : undefined}
            className={hintBelow}
          >
            <Select
              name="city"
              placeholder={t("home.setup.cityUnknown")}
              options={(cities ?? []).map((city) => ({ value: city.slug, label: city.name }))}
              defaultValue=""
              className="min-h-13"
            />
          </Field>
        ) : null}
        <Field label={t("home.setup.date")} hint={t(withVenues ? "home.setup.dateHint" : "home.setup.dateHintAll")} className={hintBelow}>
          <Input name="free_on" type="date" min={todayIso()} className="min-h-13 min-w-0" />
        </Field>
        {withVenues ? (
          <Field
            label={t("home.setup.guests")}
            hint={t("home.setup.guestsHint")}
            className={cx(hintBelow, three && ownRowWhenNarrow)}
          >
            <Input name="seats" inputMode="numeric" autoComplete="off" className="min-h-13" />
          </Field>
        ) : null}
        <BesideFields
          beside={three ? "@min-[480px]:block" : "@min-[900px]:block"}
          className={three ? ownRowWhenNarrow : ownRow}
        >
          <Button type="submit" size="lg" fullWidth className="px-4!">
            {t(withVenues ? "home.setup.submit" : "home.setup.submitAll")}
          </Button>
        </BesideFields>
      </div>
      {withVenues ? <input type="hidden" name="category" value={VENUE_KIND} /> : null}
    </>
  );
}

/** Долният ред: че нищо не се записва и тихата връзка към търсенето. Един и същ и в сивата карта. */
function PlateFoot({ withVenues }: { withVenues: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 pt-3">
      <p className="text-13 text-muted">{t(withVenues ? "home.setup.note" : "home.setup.noteAll")}</p>
      <Link href={routes.search} className={cx(directClasses, "hover:text-link-hover")}>
        {t("home.setup.direct")}
      </Link>
    </div>
  );
}

export function SetupPanel({
  cities,
  withVenues = true,
  notice,
}: {
  /** null — списъкът с градовете не се зареди (формата пак работи, без град). */
  cities: readonly City[] | null;
  /** Дали видът „Ресторанти“ е отворен; затворен — без гости и към всички фирми. */
  withVenues?: boolean;
  /** Обяснение най-горе в картата, преди заглавието: под формата остава извън първия екран. */
  notice?: ReactNode;
}) {
  return (
    <Plate>
      {notice}
      <PlateTitle id={SETUP_TITLE_ID} />
      <Form action={routes.search} role="search" aria-labelledby={SETUP_TITLE_ID}>
        <FieldsRow cities={cities} withVenues={withVenues} />
        <PlateFoot withVenues={withVenues} />
      </Form>
    </Plate>
  );
}

/**
 * Сив блок на мястото на поле. Етикетът и подсказката са вътре, но невидими: височината следва
 * пренасянето на редовете им и е точно тази на полето на всяка широчина.
 */
function FieldGhost({ label, hint }: { label: string; hint?: string }) {
  return (
    <div aria-hidden="true" className="animate-pulse rounded-control bg-tint-strong">
      <div className="invisible flex flex-col gap-1.5">
        <span className="text-13 font-bold">{label}</span>
        <span className="h-12" />
        {hint ? <span className="text-13">{hint}</span> : null}
      </div>
    </div>
  );
}

/**
 * Сивата карта с размера на пълната, докато градовете и видовете идват от сървъра. Долният ред
 * е истинският, за да не подскача страницата. Без JavaScript тази карта остава: вместо нея
 * тогава се вижда краткият вариант от <noscript> и връзка към всички въпроси.
 */
export function SetupPanelSkeleton() {
  return (
    <Plate>
      <PlateTitle id={SETUP_TITLE_ID} />
      <div className="noscript:hidden">
        <div className={cardGrid}>
          <FieldGhost label={t("setup.city.label")} hint={t("setup.city.hint")} />
          <FieldGhost label={t("setup.when.label")} />
          <FieldGhost label={t("setup.guests.label")} />
          <FieldGhost label={t("setup.budget.label")} />
          <div className={cardRow}>
            <Skeleton className="h-13 w-full @min-[440px]:w-[230px]" />
          </div>
        </div>
        <CardFoot />
      </div>
      <noscript>
        <form action={routes.search} role="search" aria-labelledby={SETUP_TITLE_ID}>
          <FieldsRow cities={null} withVenues withTown={false} />
        </form>
        <a href={setupPath} className={directClasses}>
          {t("setup.actions.allQuestions")}
        </a>
        <PlateFoot withVenues />
      </noscript>
    </Plate>
  );
}
