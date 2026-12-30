import { t } from "@/i18n";
import { getOwnerPage, getSiteStatus } from "@/lib/api";
import type { MissingCode, OwnerPage } from "@/lib/api/firmPage";
import { formatDateTime } from "@/lib/format";
import {
  DELETE_STEP_PARAM,
  firmBusyDatesHref,
  firmHallsHref,
  firmHref,
  firmMenusHref,
  firmPackagesHref,
  firmPageHref,
  firmStepsHref,
  stepHref,
} from "@/lib/routes";
import { Card, ComingHint, Icon, Notice } from "@/ui";

import { requireOwnFirm } from "../deals/firm/access";

import { ChangeNotice } from "./ChangeNotice";
import { LoadFailed } from "./load";
import { ScreenHead, ScreenNotes, StatusBadge, TextLink } from "./parts";
import { DONE, DRAFT_STEP, readDone, removeStep, type Query } from "./steps";
import { DeleteDraftForm, SubmitFirmForm } from "./StepForms";

// „Първи стъпки“ (модул BE): докъде е страницата, какво още липсва (кодовете идват от
// сървъра — правилото не се повтаря тук), причината на екипа и изпращането за одобрение.

/** Котвите на двете форми в „Страница на фирмата“. */
export const PLACE_ANCHOR = "myasto";
export const DETAILS_ANCHOR = "opisanie";

function stateText(page: OwnerPage): string {
  if (page.status === "approved") return t(page.is_listed ? "firmPage.steps.state.approved" : "firmPage.steps.state.approvedHidden");
  return t(`firmPage.steps.state.${page.status}`);
}

interface NeedLink {
  href: string;
  text: string;
  name: string;
}

interface Need {
  code: string;
  label: string;
  hint?: string;
  links: NeedLink[];
}

/** Редовете „нужно за одобрение“. Адресът се изрежда за ресторант — другите може да са само с град. */
function needs(page: OwnerPage, canWrite: boolean): Need[] {
  const venue = page.category === "venue";
  const action = (missing: boolean) =>
    !canWrite ? t("firmPage.steps.need.see") : t(missing ? "firmPage.steps.need.fill" : "firmPage.steps.need.change");
  const link = (code: string, label: string, href: string, text?: string): NeedLink => {
    const word = text ?? action(page.missing.includes(code));
    return { href, text: word, name: t("firmPage.steps.need.linkName", { action: word, item: label }) };
  };
  const form = firmPageHref(page.id);
  const rows: Need[] = (
    [
      ["description", DETAILS_ANCHOR],
      ["phone", DETAILS_ANCHOR],
      ["address", PLACE_ANCHOR],
      ["price", DETAILS_ANCHOR],
    ] satisfies [MissingCode, string][]
  )
    .filter(([code]) => code !== "address" || venue || page.missing.includes(code))
    .map(([code, anchor]) => {
      const label = t(`firmPage.steps.need.${code}`);
      return { code, label, links: [link(code, label, `${form}#${anchor}`)] };
    });
  for (const row of rows) {
    // Подсказката говори за одобряването — след него вече не важи.
    if (row.code === "phone" && page.status !== "approved") row.hint = t("firmPage.steps.need.phoneHint");
    if (row.code === "price") {
      row.hint = t(venue ? "firmPage.steps.need.priceHintVenue" : "firmPage.steps.need.priceHint");
      const packages = t("firmPage.steps.need.toPackages");
      row.links.push({ href: firmPackagesHref(page.id), text: packages, name: packages });
    }
  }
  // Код, който сайтът още не познава, пак се показва — иначе бутонът липсва без обяснение.
  for (const code of page.missing) {
    if (!rows.some((row) => row.code === code)) rows.push({ code, label: t("firmPage.steps.need.other"), links: [] });
  }
  return rows;
}

function NeedRow({ need, missing }: { need: Need; missing: boolean }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 rounded-control bg-tint px-4 py-3">
      <Icon name={missing ? "warning" : "check"} className="mt-0.5 size-6 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <p className="text-16 font-bold">
          {need.label}
          <span className="font-semibold text-muted">
            {" — "}
            {t(missing ? "firmPage.steps.need.missing" : "firmPage.steps.need.done")}
          </span>
        </p>
        {need.hint && missing ? <p className="text-14 text-muted">{need.hint}</p> : null}
      </div>
      {need.links.length > 0 ? (
        <div className="flex flex-wrap gap-x-4">
          {need.links.map((item) => (
            <TextLink key={item.href} href={item.href} label={item.name}>
              {item.text}
            </TextLink>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function MoreRow({ title, text, links, soon }: { title: string; text: string; links?: [string, string][]; soon?: boolean }) {
  return (
    <li className="flex flex-col gap-1 rounded-control border border-line px-4 py-3">
      <p className="text-16 font-bold">
        {title} {soon ? <ComingHint className="font-normal text-muted" /> : null}
      </p>
      <p className="text-14 text-muted">{text}</p>
      {links ? (
        <div className="flex flex-wrap gap-x-5">
          {links.map(([href, label]) => (
            <TextLink key={href} href={href}>
              {label}
            </TextLink>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export async function StepsScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnFirm(rawFirm);
  const result = await getOwnerPage(token, firm.id);
  if (!result.ok) {
    return (
      <LoadFailed failure={result} title={t("firmPage.pages.steps")} eyebrow={firm.name} retryHref={firmStepsHref(firm.id)} />
    );
  }
  const page = result.data;
  const writes = canWrite && !unverified;
  const venue = page.category === "venue";
  const sendable = page.status === "draft" || page.status === "returned";
  const sentOn = page.status === "pending" ? formatDateTime(page.submitted_at) : null;
  const removing = writes && page.can_delete && removeStep(query) === DRAFT_STEP;
  // Писмо с решението се обещава само когато сайтът изпраща писма.
  const mail = sendable && writes && page.can_submit ? (await getSiteStatus()).mail : true;

  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={page.name} title={t("firmPage.pages.steps")} lead={t("firmPage.steps.lead")} demo={session.isDemo} />
      <ScreenNotes done={readDone(query, [DONE.created, DONE.sent])} unverified={unverified} />

      {removing ? (
        <DeleteDraftForm firm={page.id} cancelHref={firmStepsHref(page.id)} />
      ) : (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-21">{t("firmPage.steps.state.title")}</h2>
              <StatusBadge status={page.status} />
            </div>
            <p className="text-16">{stateText(page)}</p>
            {sentOn ? <p className="text-14 text-muted">{t("firmPage.steps.state.sentOn", { date: sentOn })}</p> : null}
            {page.decision ? (
              <Notice tone="warning" title={t("firmPage.steps.reason", { date: formatDateTime(page.decision.decided_at) ?? "" })}>
                <p className="whitespace-pre-line [overflow-wrap:anywhere]">{page.decision.reason}</p>
              </Notice>
            ) : null}
            {page.change ? (
              <ChangeNotice page={page} change={page.change} formHref={`${firmPageHref(page.id)}#${PLACE_ANCHOR}`} />
            ) : null}
            {page.is_listed ? (
              <div>
                <TextLink href={firmHref(page.id)}>{t("firmPage.page.view")}</TextLink>
              </div>
            ) : null}
          </Card>

          <Card>
            <h2 className="text-21">
              {t(page.status === "approved" || page.status === "hidden" ? "firmPage.steps.need.approvedTitle" : "firmPage.steps.need.title")}
            </h2>
            {sendable ? <p className="text-14 text-muted">{t("firmPage.steps.need.lead")}</p> : null}
            <ul className="flex flex-col gap-2">
              {needs(page, writes).map((need) => (
                <NeedRow key={need.code} need={need} missing={page.missing.includes(need.code)} />
              ))}
            </ul>
            {sendable && writes ? (
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <p className="text-14 text-muted">
                  {t(!page.can_submit ? "firmPage.steps.send.waiting" : mail ? "firmPage.steps.send.ready" : "firmPage.steps.send.readyNoMail")}
                </p>
                {page.can_submit ? <SubmitFirmForm firm={page.id} again={page.status === "returned"} /> : null}
              </div>
            ) : null}
          </Card>

          <Card>
            <div className="flex flex-col gap-1">
              <h2 className="text-21">{t("firmPage.steps.more.title")}</h2>
              <p className="text-14 text-muted">{t("firmPage.steps.more.lead")}</p>
            </div>
            <ul className="grid gap-3 md:grid-cols-2">
              <MoreRow
                title={t("firmPage.steps.more.busy")}
                text={t("firmPage.steps.more.busyText")}
                links={[[firmBusyDatesHref(page.id), t("firmPage.steps.more.busyLink")]]}
              />
              <MoreRow
                title={t("firmPage.steps.more.packages")}
                text={t("firmPage.steps.more.packagesText")}
                links={[[firmPackagesHref(page.id), t("firmPage.steps.more.packagesLink")]]}
              />
              {venue ? (
                <MoreRow
                  title={t("firmPage.steps.more.venue")}
                  text={t("firmPage.steps.more.venueText")}
                  links={[
                    [firmHallsHref(page.id), t("firmPage.steps.more.halls")],
                    [firmMenusHref(page.id), t("firmPage.steps.more.menus")],
                  ]}
                />
              ) : null}
              <MoreRow title={t("firmPage.steps.more.photos")} text={t("firmPage.steps.more.photosText")} soon />
            </ul>
          </Card>

          {writes && page.can_delete ? (
            <div>
              <TextLink href={stepHref(firmStepsHref(page.id), DELETE_STEP_PARAM, DRAFT_STEP)}>
                {t("firmPage.steps.remove.link")}
              </TextLink>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
