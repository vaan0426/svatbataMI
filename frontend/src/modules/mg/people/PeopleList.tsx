import Link from "next/link";

import { t } from "@/i18n";
import type { PeopleList as People, Person } from "@/lib/api/people";
import { Card } from "@/ui";

import { editPersonHref, removePersonHref } from "./steps";
import { bySide, sideName } from "./view";

// Имената по страни и семейства. Връзките за промяна и триене ги има само за който пише и са без
// предварително теглене: списъкът може да е от стотици редове.

const rowLink = "inline-flex min-h-11 items-center text-14 font-bold underline";

function Names({ people, canWrite }: { people: Person[]; canWrite: boolean }) {
  return (
    <ul>
      {people.map((person) => (
        <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-4 border-t border-line">
          <span className="min-w-0 py-2 text-16 [overflow-wrap:anywhere]">{person.full_name}</span>
          {canWrite ? (
            <span className="ml-auto flex gap-4">
              <Link
                href={editPersonHref(person.id)}
                prefetch={false}
                className={rowLink}
                aria-label={t("people.list.editOf", { name: person.full_name })}
              >
                {t("people.list.edit")}
              </Link>
              <Link
                href={removePersonHref(person.id)}
                prefetch={false}
                className={rowLink}
                aria-label={t("people.list.removeOf", { name: person.full_name })}
              >
                {t("people.list.remove")}
              </Link>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Count({ number }: { number: number }) {
  return <span className="font-sans text-14 font-semibold text-muted"> · {number}</span>;
}

export function PeopleList({ data, canWrite }: { data: People; canWrite: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      {bySide(data).map((group) => {
        const titleId = `side-${group.side || "unset"}`;
        return (
          <section key={titleId} aria-labelledby={titleId}>
            <Card>
              <h2 id={titleId} className="text-21">
                {sideName(group.side)}
                <Count number={group.total} />
              </h2>
              <div className="grid items-start gap-x-8 gap-y-5 md:grid-cols-2">
                {group.families.map((family) => (
                  <div key={family.id} className="flex min-w-0 flex-col gap-1">
                    <h3 className="font-sans text-16 font-bold [overflow-wrap:anywhere]">{family.name}</h3>
                    <Names people={family.people} canWrite={canWrite} />
                  </div>
                ))}
                {group.alone.length > 0 ? (
                  <div className="flex min-w-0 flex-col gap-1">
                    {group.families.length > 0 ? (
                      <h3 className="font-sans text-16 font-bold text-muted">{t("people.list.noFamily")}</h3>
                    ) : null}
                    <Names people={group.alone} canWrite={canWrite} />
                  </div>
                ) : null}
              </div>
            </Card>
          </section>
        );
      })}
    </div>
  );
}
