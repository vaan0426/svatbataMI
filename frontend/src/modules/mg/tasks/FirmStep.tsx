import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCities, searchBusinesses } from "@/lib/api";
import type { BudgetLine, Task } from "@/lib/api/tasks";
import type { Wedding } from "@/lib/api/types";
import { categoryLabel } from "@/lib/categories";
import { firmHref, TASKS_CHOOSE_PARAM, TASKS_NAME_PARAM, TASKS_PATH } from "@/lib/routes";
import { Button, ButtonLink, Card, DemoMark, ErrorState, Field, Input, KindIcon, Notice, PAGE_SIZE } from "@/ui";

import { loadCosts, loadFirmName, type Costs, type FirmName } from "./firmData";
import { ChooseFirmForm, TypeFirmForm, type AmountValues } from "./FirmForms";
import { Head } from "./Head";
import { loadedPrice } from "./money";
import { viewFields, viewHref, type Step, type TaskView } from "./view";

// Стъпките „Избрахме тази“ (?izbor=, с търсене по име ?ime= и избрана фирма ?firma=) и
// „Впиши фирма“ (?vpisvane=). Кой стига дотук, решава TasksScreen. Търсенето е същото,
// публичното, от сървъра на сайта; нищо не се праща на никоя фирма.

/** Залата и храната не са редове в разходите (apps/budget/services.py). */
const VENUE = "venue";
const LINK = "inline-flex min-h-11 items-center px-1 font-bold underline";

interface FirmStepProps {
  task: Task;
  step: Step;
  view: TaskView;
  token: string;
  wedding: Wedding;
  canSeeCosts: boolean;
}

/** "1200.00" → "1200"; "1200.50" → "1200,50"; нулата е празно поле. */
function forField(value: string | null | undefined): string {
  return (loadedPrice(value) ?? "").replace(/\.0+$/, "").replace(".", ",");
}

export function amountValues(costs: Costs | null, task: number): AmountValues | null {
  if (!costs) return null;
  const line: BudgetLine | undefined = costs.byTask.get(task);
  return { agreed: forField(line?.agreed), paid: forField(line?.paid), due_date: line?.due_date ?? "" };
}

async function cityNames(): Promise<Map<string, string>> {
  const result = await getCities();
  return new Map(result.ok ? result.data.map((city) => [city.slug, city.name]) : []);
}

function TaskLine({ task }: { task: Task }) {
  return (
    <div className="flex items-start gap-3">
      <KindIcon kind={task.category} />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-13 font-bold text-muted">{t("tasks.firm.task")}</p>
        <p className="text-18 font-bold">{task.title}</p>
        <p className="text-14 text-muted">{categoryLabel(task.category)}</p>
      </div>
    </div>
  );
}

export async function FirmStep({ task, step, view, token, wedding, canSeeCosts }: FirmStepProps): Promise<ReactNode> {
  const here = viewHref(view);
  const fields = viewFields(view);
  const venue = task.category === VENUE;
  const head = (title: string) => <Head back={here} backLabel={t("common.back")} eyebrow={wedding.title} title={title} />;
  /** `picked` е фирмата от сайта, която се записва; null — вписаната в тази форма. */
  const costsNow = async (picked: number | null) => ({
    initial: venue || !canSeeCosts ? null : amountValues(await loadCosts(token, wedding.id), task.id),
    venue,
    // Досегашната фирма е друга: сумите ѝ не бива да минат мълчаливо към новата.
    otherFirm:
      picked === null ? Boolean(task.business) : Boolean(task.outside_firm) || Boolean(task.business && task.business !== picked),
  });

  if (step.typeIn !== null) {
    const [amounts, cities] = await Promise.all([costsNow(null), cityNames()]);
    const firm = task.outside_firm ?? null;
    const weddingCity = wedding.city ? (cities.get(wedding.city) ?? "") : "";
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head(t("tasks.firm.typeIn"))}
        <Card>
          <TaskLine task={task} />
          <p className="text-16">{t("tasks.firm.typeLead")}</p>
          <p className="text-14 text-muted">{t("tasks.firm.typeWho")}</p>
          {firm && task.search ? (
            <p className="text-14">
              <Link href={viewHref(view, { choose: task.id })} prefetch={false} className={LINK}>
                {t("tasks.firm.fromSite")}
              </Link>
            </p>
          ) : null}
          <TypeFirmForm
            wedding={wedding.id}
            task={task.id}
            view={fields}
            cancelHref={here}
            amounts={amounts}
            needsCity={!wedding.city}
            initial={{
              name: firm?.name ?? "",
              city: firm?.city ?? weddingCity,
              phone: firm?.phone ?? "",
              website: firm?.website ?? "",
              note: firm?.note ?? "",
            }}
          />
        </Card>
      </div>
    );
  }

  let missing = false;
  if (step.firm !== null) {
    const found = await loadFirmName(step.firm);
    // Вече избраната фирма се приема и да е свалена от сайта: сумите ѝ пак се променят.
    // Всяка друга — само от вида на задачата (номерът в адреса може да е пипан).
    if (task.business === step.firm || found?.category === task.category) {
      const amounts = await costsNow(step.firm);
      return (
        <div className="flex flex-col gap-6 pb-8">
          {head(t("tasks.firm.choose"))}
          <Card>
            <TaskLine task={task} />
            <Picked id={step.firm} firm={found} />
            <p className="flex flex-wrap items-center gap-x-4 text-14">
              <Link href={viewHref(view, { choose: task.id })} prefetch={false} className={LINK}>
                {t("tasks.firm.other")}
              </Link>
              <Link href={viewHref(view, { typeIn: task.id })} prefetch={false} className={LINK}>
                {t("tasks.firm.typeOther")}
              </Link>
            </p>
            <p className="text-14 text-muted">{t("tasks.firm.nothingSent")}</p>
            <ChooseFirmForm
              wedding={wedding.id}
              task={task.id}
              business={step.firm}
              view={fields}
              cancelHref={here}
              amounts={amounts}
            />
          </Card>
        </div>
      );
    }
    missing = true;
  }

  const cities = await cityNames();
  // Без написано име — фирмите от града на задачата; с име — във всички градове.
  const city = step.name ? null : (task.search?.city ?? null);
  const cityName = city ? (cities.get(city) ?? null) : null;
  const result = await searchBusinesses({ category: task.category, q: step.name || null, city });

  return (
    <div className="flex flex-col gap-6 pb-8">
      {head(t("tasks.firm.choose"))}
      {missing ? <Notice tone="warning">{t("tasks.firm.notFound")}</Notice> : null}
      <Card>
        <TaskLine task={task} />
        <p className="text-16">
          {t("tasks.firm.searchLead")} {t("tasks.firm.nothingSent")}
        </p>
        <form method="get" action={TASKS_PATH} role="search" className="flex flex-col gap-3 sm:flex-row sm:items-end">
          {Object.entries({ ...fields, [TASKS_CHOOSE_PARAM]: String(task.id) }).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Field label={t("tasks.firm.searchLabel")} hint={t("tasks.firm.searchHint")} className="flex-1">
            <Input name={TASKS_NAME_PARAM} type="search" maxLength={80} autoComplete="off" defaultValue={step.name} />
          </Field>
          <Button type="submit" variant="quiet" size="lg">
            {t("tasks.firm.search")}
          </Button>
        </form>
      </Card>

      {result.ok ? (
        <section aria-labelledby="firms-title" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="firms-title" className="text-26">
              {t("tasks.firm.resultsTitle", { kind: categoryLabel(task.category) })}
            </h2>
            {result.data.results.length > 0 ? (
              <p className="text-14 text-muted [overflow-wrap:anywhere]">
                {step.name
                  ? t("tasks.firm.resultsName", { name: step.name })
                  : cityName
                    ? t("tasks.firm.resultsCity", { city: cityName })
                    : t("tasks.firm.resultsAll")}
              </p>
            ) : null}
          </div>
          {result.data.results.length === 0 ? (
            <Notice>{!step.name && cityName ? t("tasks.firm.emptyCity", { city: cityName }) : t("tasks.firm.empty")}</Notice>
          ) : (
            <ul className="flex flex-col gap-3">
              {result.data.results.map((firm) => (
                <Card as="li" padding="sm" key={firm.id}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <h3 className="flex flex-wrap items-center gap-2 text-18 font-bold">
                        {firm.name}
                        {firm.is_demo ? <DemoMark /> : null}
                      </h3>
                      <p className="text-14 text-muted">{firm.city.name}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                      <Link
                        href={firmHref(firm.id)}
                        prefetch={false}
                        className={LINK}
                        aria-label={t("tasks.firm.seeName", { name: firm.name })}
                      >
                        {t("tasks.firm.see")}
                      </Link>
                      <ButtonLink
                        href={viewHref(view, { choose: task.id, firm: firm.id })}
                        prefetch={false}
                        variant="quiet"
                        aria-label={t("tasks.firm.pickName", { name: firm.name })}
                      >
                        {t("tasks.firm.pick")}
                      </ButtonLink>
                    </div>
                  </div>
                </Card>
              ))}
            </ul>
          )}
          {result.data.count > PAGE_SIZE ? (
            <p className="text-14 text-muted">{t("tasks.firm.more", { count: PAGE_SIZE })}</p>
          ) : null}
        </section>
      ) : (
        <ErrorState retryHref={viewHref(view, { choose: task.id, name: step.name })}>{errorMessage(result, "search")}</ErrorState>
      )}

      <p className="flex flex-wrap items-center gap-x-2 text-16">
        {t("tasks.firm.notListed")}
        <Link href={viewHref(view, { typeIn: task.id })} prefetch={false} className={LINK}>
          {t("tasks.firm.typeIn")}
        </Link>
      </p>
    </div>
  );
}

function Picked({ id, firm }: { id: number; firm: FirmName | null | undefined }) {
  return (
    <div className="flex flex-col gap-1 rounded-control bg-tint px-3 py-2.5 [overflow-wrap:anywhere]">
      <p className="text-13 font-bold text-muted">{t("tasks.firm.picked")}</p>
      {firm ? (
        <>
          <p className="flex flex-wrap items-center gap-2 text-18 font-bold">
            {firm.name}
            {firm.isDemo ? <DemoMark /> : null}
          </p>
          <p className="flex flex-wrap items-center gap-x-4 text-14">
            <span className="text-muted">{firm.city}</span>
            <Link href={firmHref(id)} prefetch={false} className={LINK}>
              {t("tasks.firm.see")}
            </Link>
          </p>
        </>
      ) : (
        <p className="text-16">{t(firm === null ? "tasks.firm.gone" : "tasks.firm.unloaded")}</p>
      )}
    </div>
  );
}
