import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getBusiness, getInquiryTask, getWedding, loadInquiryLimits } from "@/lib/api";
import type { ApiFailure } from "@/lib/api/core";
import { todayIso } from "@/lib/format";
import {
  INQUIRY_FIRMS_PARAM,
  INQUIRY_TASK_PARAM,
  newInquiryHref,
  parseFirmId,
  routes,
  signInHref,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { ErrorState, PageHeader } from "@/ui";

import { isUndecided, whenForm, whenSentence } from "../../mg/wedding/when";

import { inquiryGate } from "./access";
import { parseFirmIds } from "./choice";
import { DemoWays } from "./DemoWays";
import { GateNote } from "./GateNote";
import { NewInquiryForm, type ChosenFirm, type LinkedTask } from "./NewInquiryForm";

// „Ново запитване“ (/moyata-svatba/zapitvania/novo): избраните фирми и формата. Фирмите идват
// от номерата в адреса и се четат от публичните им страници — скрита или чужда на търсенето
// фирма се отбелязва и трябва да се махне.

export async function NewInquiryScreen({ query }: { query: Record<string, string | string[] | undefined> }) {
  // Без вход — към /vhod?next=<тази страница с избраните фирми> (пътя го дава proxy).
  const session = await requireUser();
  const gate = inquiryGate(session);
  const head = <PageHeader title={t("nav.pages.newInquiry")} lead={t("inquiries.form.lead")} />;
  if (gate.status !== "ok") {
    return (
      <>
        {head}
        <GateNote status={gate.status}>
          {gate.status === "demo" ? await DemoWays({ query, hasWedding: session.weddings.length > 0 }) : null}
        </GateNote>
      </>
    );
  }
  const token = await getAccessToken();
  if (!token) redirect(signInHref(routes.myWedding));

  const ids = parseFirmIds(query[INQUIRY_FIRMS_PARAM]);
  const rawTask = query[INQUIRY_TASK_PARAM];
  const taskId = parseFirmId(typeof rawTask === "string" ? rawTask : "");
  const [wedding, limits, task, results] = await Promise.all([
    getWedding(token, gate.wedding.id),
    loadInquiryLimits(),
    taskId === null ? null : getInquiryTask(token, gate.wedding.id, taskId),
    Promise.all(ids.map(async (id) => ({ id, result: await getBusiness(id) }))),
  ]);

  const failed = (failure: ApiFailure) => (
    <>
      {head}
      <ErrorState retryHref={newInquiryHref(ids, taskId)}>{errorMessage(failure)}</ErrorState>
    </>
  );
  if (!wedding.ok) return failed(wedding);
  // Задача, която не може да се прочете, не се изпуска мълчаливо — тя решава и кой вижда запитването.
  if (task && !task.ok && task.status !== 404) return failed(task);

  const firms: ChosenFirm[] = [];
  for (const { id, result } of results) {
    if (result.ok) {
      const { name, category, city, is_demo } = result.data;
      firms.push({ id, gone: false, name, category, city: city.name, isDemo: is_demo });
    } else if (result.status === 404) {
      firms.push({ id, gone: true });
    } else {
      return failed(result);
    }
  }
  const linked: LinkedTask | null = task?.ok
    ? { id: task.data.id, title: task.data.title, isPrivate: task.data.is_private }
    : null;
  const { date, expected_guests: guests, title } = wedding.data;
  // Само наистина избран ден отива в полето: не последният ден на месец и не вариант.
  const form = whenForm(wedding.data);

  return (
    <div className="flex flex-col gap-4 pb-8">
      {head}
      {session.weddings.length > 1 ? (
        <p className="text-14 font-semibold [overflow-wrap:anywhere]">{t("inquiries.form.wedding", { title })}</p>
      ) : null}
      <NewInquiryForm
        wedding={gate.wedding.id}
        firms={firms}
        max={limits.firms_per_inquiry}
        date={form === "exact" ? (date ?? "") : ""}
        dateNote={isUndecided(form) ? t("inquiries.dateNotChosen", { when: whenSentence(wedding.data) }) : undefined}
        guests={guests > 0 ? String(guests) : ""}
        today={todayIso()}
        task={linked}
        taskMissing={rawTask !== undefined && linked === null}
      />
    </div>
  );
}
