import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { listFavourites, loadInquiryLimits } from "@/lib/api";
import type { Favourite } from "@/lib/api/favourites";
import { categoryLabel } from "@/lib/categories";
import {
  DELETE_STEP_PARAM,
  DONE_PARAM,
  EDIT_STEP_PARAM,
  favouriteRowId,
  favouritesPath,
  inquiryPartHref,
  routes,
  signInHref,
  stepHref,
  TASKS_TURN_PARAM,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import {
  ButtonLink,
  buttonClasses,
  Card,
  DemoNotice,
  EmptyState,
  Icon,
  KindIcon,
  Notice,
  PageHeader,
} from "@/ui";

import { ActionNote } from "../../mg/tasks/ActionNote";
import { readerGate, writeBlock } from "../inquiries/access";
import { BackLink } from "../inquiries/BackLink";
import { CarryingLink } from "../inquiries/CarriedLinks";
import { ChoiceBar, ChoiceKeepingError, TaskSearchNote } from "../inquiries/SearchChoice";
import { readCarried, withCarried } from "../inquiries/searchHrefs";
import { FirmCard } from "../search/FirmCard";
import { loadSearchLists } from "../search/lists";

import { DropHiddenChoice } from "./DropHiddenChoice";
import { FavouriteForm } from "./FavouriteForm";
import { DONE, DONE_ROW_PARAM } from "./form";
import { RemoveFavourite } from "./RemoveFavourite";

// „Любими“ (/moyata-svatba/lyubimi): фирмите на двойката по видове, с цена и места, бележка,
// разговора с тях и отбелязване за едно запитване. „Променете“ и потвърждението за махане са
// отделни стъпки на същия адрес (?promyana=…, ?iztrivane=…). Нищо тук не се пази. Изборът и
// задачата от търсенето (?izbrani=, ?zadacha=) стоят в адреса и тук и минават по всяка връзка:
// без задачата скрито запитване би станало видимо за другия от двойката.

export type FavouritesQuery = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";
const rowNumber = (value: string | string[] | undefined): number | null => {
  const raw = first(value);
  return /^\d{1,12}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
};

/** Видовете в реда на търсенето; непознат вид — накрая. Вътре редът е на сървъра (новите отгоре). */
export function groupByKind(rows: readonly Favourite[], order: readonly string[]): [string, Favourite[]][] {
  const groups = new Map<string, Favourite[]>();
  for (const row of rows) {
    const list = groups.get(row.business.category);
    if (list) list.push(row);
    else groups.set(row.business.category, [row]);
  }
  const place = (kind: string) => {
    const index = order.indexOf(kind);
    return index < 0 ? order.length : index;
  };
  return [...groups].sort(([a], [b]) => place(a) - place(b));
}

/** Фирмите, които човекът има само в скрит ред — без общ ред, който да се отбележи. */
function onlyHidden(rows: readonly Favourite[]): number[] {
  const shared = new Set(rows.filter((row) => !row.is_private).map((row) => row.business.id));
  return rows.filter((row) => row.is_private && !shared.has(row.business.id)).map((row) => row.business.id);
}

function Head({ title = t("favourites.title"), lead, back = routes.myWedding, backLabel = t("nav.pages.myWedding") }: {
  title?: string;
  lead?: string;
  /** Накъде води „назад“; null — без връзка (профил за фирма няма „Моята сватба“). */
  back?: string | null;
  backLabel?: string;
}) {
  return (
    <div className="flex flex-col pt-4">
      {back === favouritesPath ? (
        // Обратно към списъка — с избора и задачата от адреса (BackLink ги изпуска).
        <CarryingLink href={back} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
          <Icon name="back" className="size-[18px]" />
          {backLabel}
        </CarryingLink>
      ) : back !== null ? (
        <BackLink href={back}>{backLabel}</BackLink>
      ) : null}
      <PageHeader title={title} lead={lead} />
    </div>
  );
}

export async function FavouritesScreen({ query }: { query: FavouritesQuery }) {
  const carried = readCarried({ get: (name: string) => first(query[name]) || null });
  // Изтекъл вход не изпуска избора и задачата.
  const address = withCarried(favouritesPath, carried);
  const session = await requireUser(address);
  const gate = readerGate(session);
  if (gate.status !== "ok") {
    return (
      <div className="flex flex-col gap-4 pb-8">
        <Head back={gate.status === "business" ? null : routes.myWedding} />
        <Notice
          tone="info"
          action={
            gate.status === "noWedding" ? (
              <ButtonLink href={routes.myWedding} prefetch={false}>
                {t("favourites.gate.createWedding")}
              </ButtonLink>
            ) : undefined
          }
        >
          {t(`favourites.gate.${gate.status}`)}
        </Notice>
      </div>
    );
  }
  const token = await getAccessToken();
  if (!token) redirect(signInHref(address));

  const [wedding] = gate.weddings;
  const block = writeBlock(session, wedding);
  const canWrite = block === null;
  const result = await listFavourites(token, wedding.id);
  if (!result.ok) {
    return (
      <div className="flex flex-col gap-4 pb-8">
        <Head />
        <ChoiceKeepingError retryHref={favouritesPath}>{errorMessage(result)}</ChoiceKeepingError>
      </div>
    );
  }
  const rows = result.data;

  const editing = canWrite ? rowNumber(query[EDIT_STEP_PARAM]) : null;
  const removing = canWrite ? rowNumber(query[DELETE_STEP_PARAM]) : null;
  const wanted = editing ?? removing;
  const row = wanted === null ? undefined : rows.find((item) => item.id === wanted);
  if (row && editing !== null) return <EditStep row={row} wedding={wedding.id} />;
  // Без бележка няма какво да се изгуби: „Махнете“ си е направо в реда.
  if (row && removing !== null && row.note) return <RemoveStep row={row} wedding={wedding.id} />;

  const done = first(query[DONE_PARAM]);
  const doneRow = done === DONE.saved ? rowNumber(query[DONE_ROW_PARAM]) : null;
  const turn = first(query[TASKS_TURN_PARAM]);
  const missing = done === DONE.missing || (wanted !== null && !row);

  const [{ firms_per_inquiry: choiceMax }, { kinds }] = await Promise.all([loadInquiryLimits(), loadSearchLists()]);
  const groups = groupByKind(
    rows,
    kinds.map((kind) => kind.key),
  );

  return (
    <div className="flex flex-col gap-4 pb-8">
      <Head lead={t("favourites.lead")} />
      <TaskSearchNote />
      {block === "unverified" ? <Notice tone="warning">{t("favourites.gate.unverified")}</Notice> : null}
      {done === DONE.removed ? (
        <ActionNote key={turn} tone="success" arrived>
          {t("favourites.done.removed")}
        </ActionNote>
      ) : null}
      {missing ? <Notice tone="info">{t("favourites.done.missing")}</Notice> : null}
      {session.weddings.length > 1 ? (
        <p className="text-14 font-semibold [overflow-wrap:anywhere]">{t("favourites.list.wedding", { title: wedding.title })}</p>
      ) : null}
      {rows.length === 0 ? (
        // Празният списък не значи, че човекът няма любими: ред с фирма, която сайтът не показва в
        // момента, не идва от сървъра и се връща заедно с нея. Затова изречението за това е и тук.
        <EmptyState
          title={t("favourites.list.empty.title")}
          action={
            <CarryingLink href={routes.search} className={buttonClasses()}>
              {t("favourites.list.search")}
            </CarryingLink>
          }
        >
          <p>{t("favourites.list.empty.text")}</p>
          <p className="mt-2">{t("favourites.list.shownOnly")}</p>
        </EmptyState>
      ) : (
        <>
          {rows.some((item) => item.business.is_demo) ? <DemoNotice /> : null}
          <DropHiddenChoice firms={onlyHidden(rows)} />
          {groups.map(([kind, items]) => (
            <section key={kind} aria-labelledby={`vid-${kind}`} className="flex flex-col gap-3 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <KindIcon kind={kind} size="sm" />
                <h2 id={`vid-${kind}`} className="text-21">
                  {categoryLabel(kind)}
                </h2>
                <p className="text-14 text-muted">{tn("favourites.list.count", items.length)}</p>
              </div>
              <ul className="flex flex-col gap-4">
                {items.map((item) => (
                  <li key={item.id} id={favouriteRowId(item.id)} className="scroll-mt-4">
                    <FirmCard
                      firm={item.business}
                      // Оттук няма търсене, към което страницата на фирмата да връща.
                      fromSearch={false}
                      // Запитването оттук е общо: скрит ред не се отбелязва, за да не излезе изненадата.
                      choiceMax={item.is_private ? undefined : choiceMax}
                      footer={
                        <RowDetails
                          row={item}
                          fromTask={carried.task !== null}
                          wedding={wedding.id}
                          canWrite={canWrite}
                          saved={doneRow === item.id ? turn : null}
                        />
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="text-13 text-muted">{t("favourites.list.shownOnly")}</p>
          <div>
            <CarryingLink href={routes.search} className={buttonClasses("quiet")}>
              {t("favourites.list.search")}
            </CarryingLink>
          </div>
          <ChoiceBar max={choiceMax} kindsShown={rows.filter((item) => !item.is_private).map((item) => item.business.category)} />
        </>
      )}
    </div>
  );
}

/** Каквото редът добавя под фирмата: скрит ли е, бележката, разговорът и действията. */
function RowDetails({
  row,
  wedding,
  canWrite,
  saved,
  fromTask,
}: {
  row: Favourite;
  wedding: number;
  canWrite: boolean;
  /** Поредното действие, след което редът казва „Запазено“; null — не казва нищо. */
  saved: string | null;
  /** Адресът носи задача — търсенето е тръгнало от нея. */
  fromTask: boolean;
}) {
  const { name } = row.business;
  // Ред без нищо за добавяне (пробният профил, без бележка) — без празна черта под картата.
  if (saved === null && !canWrite && !row.is_private && !row.note && !row.asked) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      {saved !== null ? (
        <ActionNote key={saved} tone="success" arrived>
          {t("favourites.done.saved")}
        </ActionNote>
      ) : null}
      {row.is_private ? (
        <div className="flex flex-col gap-1">
          <p className="flex items-start gap-2 text-14 font-bold">
            <Icon name="lock" className="size-5" />
            {t("favourites.list.onlyYou")}
          </p>
          <p className="text-13 text-muted">
            {t(fromTask ? "favourites.list.hiddenChoiceFromTask" : "favourites.list.hiddenChoice")}
          </p>
        </div>
      ) : null}
      {row.note ? (
        <div className="rounded-control bg-tint px-4 py-2">
          <p className="text-13 font-bold text-muted">{t("favourites.list.noteLabel")}</p>
          <p className="whitespace-pre-line text-14 [overflow-wrap:anywhere]">{row.note}</p>
        </div>
      ) : null}
      {row.asked ? (
        <p className="flex flex-wrap items-center gap-x-2 text-14">
          <span>{t("favourites.list.asked")}</span>
          <CarryingLink
            href={inquiryPartHref(row.asked.inquiry, row.asked.recipient)}
            className="inline-flex min-h-11 items-center font-bold underline"
          >
            {t("favourites.list.askedOpen")}
            <span className="sr-only">: {name}</span>
          </CarryingLink>
        </p>
      ) : null}
      {canWrite ? (
        <div className="flex flex-wrap items-start gap-3">
          <CarryingLink href={stepHref(favouritesPath, EDIT_STEP_PARAM, row.id)} className={buttonClasses("quiet")}>
            {t("favourites.list.edit")}
            <span className="sr-only">: {name}</span>
          </CarryingLink>
          {row.note ? (
            <CarryingLink href={stepHref(favouritesPath, DELETE_STEP_PARAM, row.id)} className={buttonClasses("quiet")}>
              {t("favourites.list.remove")}
              <span className="sr-only">: {name}</span>
            </CarryingLink>
          ) : (
            <RemoveFavourite
              wedding={wedding}
              favourite={row.id}
              firm={row.business.id}
              label={t("favourites.list.remove")}
              name={name}
              unnoted
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

function StepFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 pb-8">
      <Head title={title} back={favouritesPath} backLabel={t("favourites.edit.back")} />
      <Card>{children}</Card>
    </div>
  );
}

function EditStep({ row, wedding }: { row: Favourite; wedding: number }) {
  return (
    <StepFrame title={t("favourites.edit.title", { name: row.business.name })}>
      <FavouriteForm
        wedding={wedding}
        favourite={row.id}
        firm={row.business.id}
        note={row.note}
        isPrivate={row.is_private}
        canHide={row.can_hide}
      />
    </StepFrame>
  );
}

function RemoveStep({ row, wedding }: { row: Favourite; wedding: number }) {
  return (
    <StepFrame title={t("favourites.remove.title", { name: row.business.name })}>
      <div className="flex flex-col gap-4">
        <p className="text-16">{t("favourites.remove.withNote")}</p>
        <p className="whitespace-pre-line rounded-control bg-tint px-4 py-2 text-14 [overflow-wrap:anywhere]">{row.note}</p>
        <p className="text-14 text-muted">{t(row.is_private ? "favourites.remove.mine" : "favourites.remove.shared")}</p>
        <div className="flex flex-wrap items-start gap-x-5 gap-y-2">
          <RemoveFavourite
            wedding={wedding}
            favourite={row.id}
            firm={row.business.id}
            label={t("favourites.remove.submit")}
            variant="danger"
          />
          <CarryingLink href={favouritesPath} className="inline-flex min-h-11 items-center font-bold underline">
            {t("favourites.remove.cancel")}
          </CarryingLink>
        </div>
      </div>
    </StepFrame>
  );
}
