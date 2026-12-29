import { t } from "@/i18n";
import type { OwnerPage, PageChange } from "@/lib/api/firmPage";
import { formatDateTime } from "@/lib/format";
import { Notice } from "@/ui";

import { TextLink } from "./parts";

// Какво е на страницата сега и какво чака (или не е прието) — за одобрена фирма с нови име, град
// или адрес. Само сменените полета: сегашното до новото, на телефон едно под друго.

function textOf(data: Pick<PageChange, "name" | "city" | "address">, field: PageChange["fields"][number]): string {
  return field === "city" ? data.city.name : data[field].trim() || t("firmPage.page.empty");
}

export function ChangeNotice({ page, change, formHref }: { page: OwnerPage; change: PageChange; formHref?: string }) {
  const waiting = change.state === "waiting";
  const sentOn = waiting ? formatDateTime(change.sent_at) : null;
  const title = waiting
    ? t("firmPage.change.waitingTitle")
    : t("firmPage.change.returnedTitle", { date: formatDateTime(change.decision?.decided_at ?? null) ?? "" });

  return (
    <Notice tone={waiting ? "info" : "warning"} title={title} className="max-w-3xl">
      <div className="flex flex-col gap-3 text-ink">
        {change.decision ? <p className="whitespace-pre-line font-bold [overflow-wrap:anywhere]">{change.decision.reason}</p> : null}
        <p>
          {waiting
            ? t(page.is_listed ? "firmPage.change.waitingText" : "firmPage.change.waitingTextHidden")
            : t("firmPage.change.returnedText")}
        </p>
        <dl className="flex flex-col gap-3">
          {change.fields.map((field) => (
            <div key={field} className="grid gap-x-4 gap-y-1 border-t border-line-strong pt-2 sm:grid-cols-2">
              <dt className="font-bold sm:col-span-2">{t(`firmPage.page.place.${field}`)}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">
                <span className="block text-13 text-muted">{t("firmPage.change.now")}</span>
                {textOf(page, field)}
              </dd>
              <dd className="min-w-0 [overflow-wrap:anywhere]">
                <span className="block text-13 text-muted">{t(waiting ? "firmPage.change.next" : "firmPage.change.refused")}</span>
                <strong>{textOf(change, field)}</strong>
              </dd>
            </div>
          ))}
        </dl>
        {waiting && change.latitude !== null ? <p>{t("firmPage.change.pin")}</p> : null}
        {sentOn ? <p className="text-13 text-muted">{t("firmPage.change.sentOn", { date: sentOn })}</p> : null}
        {formHref ? (
          <div>
            <TextLink href={formHref}>{t("firmPage.change.toForm")}</TextLink>
          </div>
        ) : null}
      </div>
    </Notice>
  );
}
