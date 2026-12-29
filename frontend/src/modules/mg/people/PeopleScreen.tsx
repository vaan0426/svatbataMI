import Link from "next/link";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getPeople } from "@/lib/api";
import type { PeopleList as People } from "@/lib/api/people";
import { PEOPLE_ADD_ANCHOR, peoplePath, routes } from "@/lib/routes";
import { buttonClasses, ButtonLink, Card, EmptyState, ErrorState, Icon, Notice, PageHeader, PlanMark } from "@/ui";

import { findPeopleWedding } from "./access";
import { AddPeopleForm } from "./AddPeopleForm";
import { DeletePerson } from "./DeletePerson";
import { DetailedListNote } from "./DetailedListNote";
import { PeopleList } from "./PeopleList";
import { PersonForm } from "./PersonForm";
import { readDone, readStep, type Query, type Step } from "./steps";
import { familyOptions, findPerson } from "./view";

// „Гости“ (модул MG): безплатният списък с имена — колко са, кои са по страни и семейства,
// добавяне (по един или с готов списък), промяна и триене. Пробният профил само гледа.

function Head({ title, back, backLabel, children }: { title: string; back: string; backLabel: string; children?: ReactNode }) {
  return (
    <div>
      <Link href={back} prefetch={false} className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-bold underline">
        <Icon name="back" className="size-[18px]" />
        <span>{backLabel}</span>
      </Link>
      <PageHeader title={title} className="pb-0 pt-2 sm:pb-0 sm:pt-2">
        {children}
      </PageHeader>
    </div>
  );
}

const toWedding = { back: routes.myWedding, backLabel: t("people.back") };

/** Екран само с едно съобщение: без сватба, без право, неуспешно четене. */
function Only({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <Head {...toWedding} title={t("nav.pages.people")} />
      {children}
    </div>
  );
}

function CountBox({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-control bg-tint px-3 py-2.5">
      <dt className="text-12 font-bold text-muted">{label}</dt>
      <dd className="text-21 font-extrabold text-main">{value}</dd>
    </div>
  );
}

/** Колко са; родител вижда само своята страна и затова няма разделяне по страни. */
function Counts({ data }: { data: People }) {
  const { counts, expected_guests: expected, my_side: ownSide } = data;
  return (
    <section aria-label={t("people.counts.label")} className="flex flex-col gap-2">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <CountBox label={t("people.counts.total")} value={counts.total} />
        {ownSide ? null : (
          <>
            <CountBox label={t("people.sides.bride")} value={counts.bride} />
            <CountBox label={t("people.sides.groom")} value={counts.groom} />
            <CountBox label={t("people.sides.both")} value={counts.both} />
          </>
        )}
        <CountBox label={t("people.counts.families")} value={counts.families} />
        {counts.unset > 0 ? <CountBox label={t("people.sides.unset")} value={counts.unset} /> : null}
      </dl>
      {expected ? (
        <p className="text-14 text-muted">
          {t("people.counts.expected", {
            names: tn("people.counts.names", counts.total),
            guests: tn("common.count.guests", expected),
          })}
        </p>
      ) : null}
    </section>
  );
}

function MoreThanExpected({ data, canEditWedding }: { data: People; canEditWedding: boolean }) {
  const expected = data.expected_guests;
  if (!expected || data.counts.total <= expected) return null;
  return (
    <Notice
      title={t("people.more.title")}
      action={
        canEditWedding ? (
          <Link
            href={`${routes.myWedding}#edit-title`}
            prefetch={false}
            className="inline-flex min-h-11 items-center font-bold underline"
          >
            {t("people.more.action")}
          </Link>
        ) : null
      }
    >
      {t("people.more.text", {
        names: tn("people.counts.names", data.counts.total),
        guests: tn("common.count.guests", expected),
      })}
    </Notice>
  );
}

function StepScreen({ step, data, wedding }: { step: Step; data: People; wedding: number }) {
  const person = findPerson(data, step.person)!;
  const back = { back: peoplePath, backLabel: t("nav.pages.people") };
  return (
    <div className="flex flex-col gap-6 pb-8">
      {step.type === "edit" ? (
        <>
          <Head {...back} title={t("people.edit.title")} />
          <Card>
            <PersonForm
              wedding={wedding}
              person={person.id}
              ownSide={data.my_side}
              families={familyOptions(data)}
              initial={{
                full_name: person.full_name,
                side: person.side,
                family: person.family === null ? "" : String(person.family),
                new_family: "",
              }}
            />
          </Card>
        </>
      ) : (
        <>
          <Head {...back} title={t("people.remove.title")} />
          <DeletePerson wedding={wedding} person={person.id} name={person.full_name} />
        </>
      )}
    </div>
  );
}

export async function PeopleScreen({ query }: { query: Query }) {
  const found = await findPeopleWedding();
  if (found.status === "none") {
    return (
      <Only>
        <Notice
          title={t("people.noWedding.title")}
          action={
            <ButtonLink href={routes.myWedding} variant="quiet">
              {t("people.noWedding.action")}
            </ButtonLink>
          }
        >
          {t("people.noWedding.text")}
        </Notice>
      </Only>
    );
  }
  if (found.status === "failed") {
    return (
      <Only>
        <ErrorState retryHref={peoplePath}>{found.message}</ErrorState>
      </Only>
    );
  }

  const { token, wedding, me, canRead, canWrite, unverified, canEditWedding } = found;
  if (!canRead) {
    return (
      <Only>
        <Notice>{t("people.noAccess")}</Notice>
      </Only>
    );
  }
  const result = await getPeople(token, wedding.id);
  if (!result.ok) {
    return (
      <Only>
        <ErrorState retryHref={peoplePath}>{errorMessage(result)}</ErrorState>
      </Only>
    );
  }
  const data = result.data;

  // Който само гледа (и пробният профил) няма стъпки за запис: адресът им показва списъка.
  const step = canWrite ? readStep(query) : null;
  if (step && findPerson(data, step.person)) return <StepScreen step={step} data={data} wedding={wedding.id} />;

  const done = readDone(query);
  const total = data.counts.total;
  const full = data.limit !== null && total >= data.limit;
  const ownSide = data.my_side;
  // След добавяне формата за нови хора започва наново: ключът ѝ се сменя с броя.

  return (
    <div className="flex flex-col gap-6 pb-8">
      <Head {...toWedding} title={t("nav.pages.people")}>
        <div>
          <PlanMark kind="free" />
        </div>
        <p className="max-w-lead text-16 text-muted">{t("people.lead")}</p>
        <p className="text-14 font-bold [overflow-wrap:anywhere]">{t("people.wedding", { name: wedding.title })}</p>
      </Head>

      {done && !step ? <Notice tone="success">{done}</Notice> : null}
      {step ? <Notice tone="warning">{t("people.gone")}</Notice> : null}
      {unverified ? <Notice tone="warning">{t("people.unverified")}</Notice> : null}
      {ownSide ? <Notice>{t(canWrite ? `people.ownSide.${ownSide}` : `people.ownSideReadOnly.${ownSide}`)}</Notice> : null}

      {total > 0 ? (
        <>
          <Counts data={data} />
          <MoreThanExpected data={data} canEditWedding={canEditWedding} />
          {canWrite && !full ? (
            <div>
              <a href={`#${PEOPLE_ADD_ANCHOR}`} className={buttonClasses("quiet")}>
                {t("people.list.addLink")}
              </a>
            </div>
          ) : null}
          <PeopleList data={data} canWrite={canWrite} />
        </>
      ) : (
        <EmptyState title={t("people.empty.title")}>
          {t(canWrite ? "people.empty.text" : "people.empty.textReadOnly")}
        </EmptyState>
      )}

      {canWrite ? (
        <section id={PEOPLE_ADD_ANCHOR} aria-labelledby="add-title" className="flex scroll-mt-4 flex-col gap-4">
          <h2 id="add-title" className="text-26">
            {t("people.add.title")}
          </h2>
          {full ? (
            <Notice>{t("people.add.full", { limit: data.limit! })}</Notice>
          ) : (
            <Card>
              <AddPeopleForm key={total} wedding={wedding.id} ownSide={ownSide} families={familyOptions(data)} />
            </Card>
          )}
        </section>
      ) : null}

      <DetailedListNote me={me} />
    </div>
  );
}
