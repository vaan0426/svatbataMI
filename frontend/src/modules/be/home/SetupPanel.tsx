import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { routes } from "@/lib/routes";
import { Button, cx, Field, Input, Select, Skeleton } from "@/ui";

import { VENUE_KIND } from "../search/filters";

// Картата „Започнете със своята сватба“ горе на началната страница: къде, дата и гости, и
// златният бутон към ресторантите в търсенето. Обикновена форма с GET към /tarsene, която нищо
// не записва. Имената на полетата са тези на търсенето (city, free_on, seats, category); празно
// поле търсенето приема за липсващо, а сгрешен брой гости обяснява под своето поле там.
// Подрежда се по собствената си широчина (@container): в тясна колона полетата са едно под
// друго, до снимките — по две, в ден с двойка — на един ред.
// Без JavaScript формата от потока остава скрита и сивата карта не се сменя, затова в нея има
// своя форма в <noscript> — без град, защото списъкът с градовете идва с потока. (Самата
// страница на търсенето засега се показва само с JavaScript — заради loading.tsx.)
// Какво стои на това място според това кой гледа, решава HomePanel; тук е само формата.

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

function PlateTitle({ id, as: Heading = "h2" }: { id: string; as?: "h2" | "h3" }) {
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

/**
 * Редът с полетата и златният бутон. withTown=false е за картата без JavaScript: списъкът с
 * градовете още не е дошъл и полето за град го няма. Бутонът е с по-малък отстъп отстрани
 * (px-4!), за да остане надписът му на един ред и в половин колона, и на 320 px.
 */
function FieldsRow({
  cities,
  withVenues,
  withTown = true,
  preview = false,
}: {
  cities: readonly City[] | null;
  withVenues: boolean;
  withTown?: boolean;
  preview?: boolean;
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
          <Button type={preview ? "button" : "submit"} size="lg" fullWidth className="px-4!">
            {t(withVenues ? "home.setup.submit" : "home.setup.submitAll")}
          </Button>
        </BesideFields>
      </div>
      {withVenues ? <input type="hidden" name="category" value={VENUE_KIND} /> : null}
    </>
  );
}

/** Долният ред: че нищо не се записва и тихата връзка към търсенето. Един и същ и в сивата карта. */
function PlateFoot({ withVenues, preview = false }: { withVenues: boolean; preview?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 pt-3">
      <p className="text-13 text-muted">{t(withVenues ? "home.setup.note" : "home.setup.noteAll")}</p>
      {preview ? (
        <span className={directClasses}>{t("home.setup.direct")}</span>
      ) : (
        <Link href={routes.search} className={cx(directClasses, "hover:text-link-hover")}>
          {t("home.setup.direct")}
        </Link>
      )}
    </div>
  );
}

export function SetupPanel({
  cities,
  withVenues = true,
  sample,
  notice,
}: {
  /** null — списъкът с градовете не се зареди (формата пак работи, без град). */
  cities: readonly City[] | null;
  /** Дали видът „Ресторанти“ е отворен; затворен — без гости и към всички фирми. */
  withVenues?: boolean;
  /** Само за мострата на /vizia: свое id на заглавието; нищо не се изпраща и не води никъде. */
  sample?: { titleId: string };
  /** Обяснение най-горе в картата, преди заглавието: под формата остава извън първия екран. */
  notice?: ReactNode;
}) {
  const titleId = sample?.titleId ?? SETUP_TITLE_ID;
  const content = (
    <>
      <FieldsRow cities={cities} withVenues={withVenues} preview={Boolean(sample)} />
      <PlateFoot withVenues={withVenues} preview={Boolean(sample)} />
    </>
  );
  return (
    <Plate>
      {notice}
      <PlateTitle id={titleId} as={sample ? "h3" : "h2"} />
      {sample ? (
        <div role="group" aria-labelledby={titleId}>
          {content}
        </div>
      ) : (
        <Form action={routes.search} role="search" aria-labelledby={titleId}>
          {content}
        </Form>
      )}
    </Plate>
  );
}

/**
 * Сив блок на мястото на поле. Етикетът и подсказката са вътре, но невидими: височината следва
 * пренасянето на редовете им и е точно тази на полето на всяка широчина.
 */
function FieldGhost({ label, hint, className }: { label: string; hint?: string; className?: string }) {
  return (
    <div aria-hidden="true" className={cx("animate-pulse rounded-control bg-tint-strong", className)}>
      <div className="invisible flex flex-col gap-1.5">
        <span className="text-13 font-bold">{label}</span>
        <span className="h-13" />
        {hint ? <span className="text-13">{hint}</span> : null}
      </div>
    </div>
  );
}

/**
 * Сивата карта с размера на формата, докато градовете и видовете идват от сървъра. Долният ред
 * е истинският, за да не подскача страницата. Без JavaScript тази карта остава: вместо сивите
 * блокове тогава се вижда формата от <noscript>.
 */
export function SetupPanelSkeleton() {
  return (
    <Plate>
      <PlateTitle id={SETUP_TITLE_ID} />
      <div className={cx(row, threeFields, "noscript:hidden")}>
        <FieldGhost label={t("home.setup.city")} />
        <FieldGhost label={t("home.setup.date")} hint={t("home.setup.dateHint")} />
        <FieldGhost label={t("home.setup.guests")} hint={t("home.setup.guestsHint")} className={ownRowWhenNarrow} />
        <BesideFields beside="@min-[480px]:block" className={ownRowWhenNarrow}>
          <Skeleton className="h-13 @min-[900px]:w-[225px]" />
        </BesideFields>
      </div>
      <noscript>
        <form action={routes.search} role="search" aria-labelledby={SETUP_TITLE_ID}>
          <FieldsRow cities={null} withVenues withTown={false} />
        </form>
      </noscript>
      <PlateFoot withVenues />
    </Plate>
  );
}
