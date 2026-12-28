import Link from "next/link";
import { notFound } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getVenueHall } from "@/lib/api";
import type { VenueTable } from "@/lib/api/venues";
import { DELETE_STEP_PARAM, EDIT_STEP_PARAM, firmHallHref, firmHallsHref, firmLayoutHref, stepHref } from "@/lib/routes";
import { Badge, ButtonLink, Card, EmptyState, ErrorState } from "@/ui";

import { idFromPath, requireOwnVenue } from "./access";
import { DeleteStep } from "./DeleteStep";
import { tableFormValues } from "./form";
import { LayoutForm } from "./LayoutForm";
import { ScreenHead, ScreenNotes } from "./parts";
import { quotedName } from "./quotedName";
import { LAYOUT_STEP, readSteps, type Query } from "./steps";
import { shortLabel, tableText } from "./tableName";
import { TableForm } from "./TableForm";

// Една подредба (модул RES): масите ѝ като списък (не чертеж) с добавяне, промяна и триене.

/** Първо масата на младоженците, после по номер или име („2“ преди „10“, „Маса 7“ е 7); еднаквите — по реда на добавяне. */
export function sortTables(tables: readonly VenueTable[]): VenueTable[] {
  return [...tables].sort(
    (a, b) => Number(b.is_head) - Number(a.is_head) || shortLabel(a.label).localeCompare(shortLabel(b.label), "bg", { numeric: true }) || a.id - b.id,
  );
}

const ROW_LINK = "inline-flex min-h-11 items-center px-1 font-bold underline";

function TableRow({ table, href, canWrite }: { table: VenueTable; href: string; canWrite: boolean }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 text-16 font-bold [overflow-wrap:anywhere]">
          {tableText("res.tables.row", table.label)}
          {table.is_head ? <Badge tone="gold">{t("res.tables.head")}</Badge> : null}
        </p>
        <p className="text-14 text-muted">
          {tn("res.count.seats", table.seats)} · {t(`res.tables.shapes.${table.shape}`)}
        </p>
      </div>
      {canWrite ? (
        <div className="-mx-1 flex gap-4">
          <Link
            href={stepHref(href, EDIT_STEP_PARAM, table.id)}
            prefetch={false}
            className={ROW_LINK}
            aria-label={tableText("res.tables.editName", table.label)}
          >
            {t("res.tables.edit")}
          </Link>
          <Link
            href={stepHref(href, DELETE_STEP_PARAM, table.id)}
            prefetch={false}
            className={`${ROW_LINK} text-error hover:text-error`}
            aria-label={tableText("res.tables.deleteName", table.label)}
          >
            {t("res.tables.delete")}
          </Link>
        </div>
      ) : null}
    </li>
  );
}

export async function LayoutScreen({
  rawFirm,
  rawHall,
  rawLayout,
  query,
}: {
  rawFirm: string;
  rawHall: string;
  rawLayout: string;
  query: Query;
}) {
  const { session, firm, token, canWrite, unverified } = await requireOwnVenue(rawFirm);
  const hallId = idFromPath(rawHall);
  const layoutId = idFromPath(rawLayout);
  // Залата носи подредбите и масите си; подредба от друга зала все едно я няма.
  const result = await getVenueHall(token, firm.id, hallId);
  const here = firmLayoutHref(firm.id, hallId, layoutId);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead back={firmHallsHref(firm.id)} backLabel={t("res.back.halls")} title={t("res.pages.layout")} />
        <ErrorState retryHref={here}>{errorMessage(result)}</ErrorState>
      </div>
    );
  }
  const hall = result.data;
  const layout = hall.layouts.find((item) => item.id === layoutId);
  if (!layout) notFound();

  const ids = { firm: firm.id, hall: hall.id, layout: layout.id };
  const tables = sortTables(layout.tables);
  const steps = readSteps(query);
  const backHere = { back: here, backLabel: t("res.back.layout", { name: quotedName(layout.name) }) };

  // Пробният профил няма стъпки за запис: адресът им показва самите маси.
  if (canWrite && steps.remove === LAYOUT_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.remove.layoutTitle", { name: quotedName(layout.name) })} />
        <ScreenNotes done={null} unverified={unverified} />
        <DeleteStep
          kind="layout"
          ids={ids}
          lines={[
            tables.length === 0
              ? t("res.remove.layoutEmpty")
              : t("res.remove.layoutWith", { tables: tn("res.count.tables", tables.length) }),
            t("res.remove.layoutWedding"),
          ]}
          submitLabel={t("res.remove.layoutSubmit")}
          cancelHref={here}
        />
      </div>
    );
  }
  if (canWrite && steps.edit === LAYOUT_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.layouts.editTitle")} />
        <ScreenNotes done={null} unverified={unverified} />
        <Card>
          <LayoutForm mode="edit" firm={firm.id} hall={hall.id} layout={layout.id} initialName={layout.name} cancelHref={here} />
        </Card>
      </div>
    );
  }
  const removed = canWrite ? tables.find((table) => String(table.id) === steps.remove) : undefined;
  if (removed) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={tableText("res.remove.tableTitle", removed.label)} />
        <ScreenNotes done={null} unverified={unverified} />
        <DeleteStep
          key={removed.id}
          kind="table"
          ids={{ ...ids, table: removed.id }}
          lines={[t("res.remove.tableWith", { seats: tn("res.count.seats", removed.seats) }), t("res.remove.tableWedding")]}
          submitLabel={t("res.remove.tableSubmit")}
          cancelHref={here}
        />
      </div>
    );
  }
  const edited = canWrite ? tables.find((table) => String(table.id) === steps.edit) : undefined;
  if (edited) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={tableText("res.tables.editTitle", edited.label)} />
        <ScreenNotes done={null} unverified={unverified} />
        <Card>
          <TableForm key={edited.id} mode="edit" {...ids} table={edited.id} initial={tableFormValues(edited)} cancelHref={here} />
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead
        back={firmHallHref(firm.id, hall.id)}
        backLabel={t("res.back.hall", { name: quotedName(hall.name) })}
        eyebrow={t("res.layouts.eyebrow", { name: quotedName(hall.name) })}
        title={layout.name}
        demo={session.isDemo}
        lead={
          tables.length === 0 ? null : (
            <p>
              {t("res.layouts.total", {
                tables: tn("res.count.tables", tables.length),
                seats: tn("res.count.seats", layout.capacity),
              })}
            </p>
          )
        }
        actions={
          canWrite ? (
            <>
              <ButtonLink href={stepHref(here, EDIT_STEP_PARAM, LAYOUT_STEP)} prefetch={false} variant="quiet">
                {t("res.layouts.edit")}
              </ButtonLink>
              <ButtonLink href={stepHref(here, DELETE_STEP_PARAM, LAYOUT_STEP)} prefetch={false} variant="danger">
                {t("res.layouts.delete")}
              </ButtonLink>
            </>
          ) : null
        }
      />
      <ScreenNotes done={steps.done} unverified={unverified} />

      <section aria-labelledby="tables-title" className="flex flex-col gap-4">
        <h2 id="tables-title" className="text-26">
          {t("res.tables.title")}
        </h2>
        {tables.length === 0 ? (
          <EmptyState title={t("res.tables.emptyTitle")}>{canWrite ? t("res.tables.emptyText") : null}</EmptyState>
        ) : (
          <Card padding="sm">
            <ul className="flex flex-col divide-y divide-line">
              {tables.map((table) => (
                <TableRow key={table.id} table={table} href={here} canWrite={canWrite} />
              ))}
            </ul>
          </Card>
        )}
      </section>

      {canWrite ? (
        <section aria-labelledby="add-table-title" className="flex flex-col gap-4">
          <h2 id="add-table-title" className="text-26">
            {t("res.tables.addTitle")}
          </h2>
          <Card>
            <TableForm mode="create" {...ids} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}
