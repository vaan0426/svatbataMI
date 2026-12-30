import { redirect } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getOwnerPartner, getTrackState, listTasks } from "@/lib/api";
import type { PersonalTrack, Task, TrackState } from "@/lib/api/tasks";
import { tasksHref } from "@/lib/routes";
import { ButtonLink, Card, EmptyState, ErrorState, Notice, PAGE_SIZE, Pagination, pageCount } from "@/ui";

import { isActiveWedding } from "../wedding/plan";

import { ActionNote } from "./ActionNote";
import { kindOptions } from "./context";
import { loadFirmData, type FirmData } from "./firmData";
import { FirmPart } from "./FirmPart";
import { Head, ScreenHead } from "./Head";
import { commonSentence, startedTrack } from "./plan";
import { PlanTabs } from "./PlanTabs";
import { SentFailedNote } from "./SentFailedNote";
import { PrivacySwitch } from "./PrivacySwitch";
import { StartPlanForm } from "./StartPlanForm";
import { TaskForm } from "./TaskForm";
import { TaskRow } from "./TaskRow";
import { START_SLUGS, viewFields, viewHref, viewQuery, type Step, type TaskView } from "./view";
import { visibilityText } from "./visibilityText";

// Частта „Моят план“ (само за двамата от двойката): началните въпроси, докато списъкът не е
// пуснат; после моят списък с ключа „само аз / двамата“. За списъка на другия тук не се чете и
// не се казва нищо освен това, което сървърът дава за общата част.

const ADD_ANCHOR = "nova-zadacha";

interface PlanProps {
  view: TaskView;
  step: Step;
  token: string;
  /** date — за минала сватба не се казва, че другият може да бъде поканен. */
  wedding: { id: number; title: string; date: string | null };
  canWrite: boolean;
  unverified: boolean;
  isDemo: boolean;
  canSeeCosts: boolean;
  canSeeInquiries: boolean;
}

/**
 * Чака ли вече покана към другия. Без него в сватбата тук стига само собственикът ѝ. Без отговор
 * от сървъра — не: подсказката „поканете“ води пак там, където поканата се вижда.
 */
async function invitationWaits(token: string, wedding: number): Promise<boolean> {
  const result = await getOwnerPartner(token, wedding);
  return result.ok && result.data.state === "waiting";
}

/** Другият още не влиза. Който само гледа, не чува какво „можете“ да правите. */
function Alone({
  state,
  canWrite,
  waits,
  started = false,
}: {
  state: TrackState;
  canWrite: boolean;
  /** Поканата към другия вече е направена и чака. */
  waits: boolean;
  started?: boolean;
}) {
  if (state.two_logins) return null;
  // При пуснат план не се казва „можете да го започнете“.
  const can = started ? "tasks.plan.alone.startedText" : "tasks.plan.alone.text";
  const invite = waits ? "tasks.plan.alone.waits" : canWrite ? "tasks.plan.alone.inviteHim" : "tasks.plan.alone.invite";
  return (
    <Notice title={t("tasks.plan.alone.title")}>
      {canWrite ? `${t(can)} ` : null}
      {t(invite)}
    </Notice>
  );
}

/** Списъкът не е пуснат: какво ще стане и кой от двамата е човекът. */
function Intro({ state, canWrite, isDemo }: { state: TrackState; canWrite: boolean; isDemo: boolean }) {
  const open = state.can_start ?? [];
  const only = open.length === 1 ? open[0] : null;
  const label: Record<PersonalTrack, string> = {
    bride: t("tasks.plan.intro.bride"),
    groom: t("tasks.plan.intro.groom"),
  };
  return (
    <Card>
      <p className="text-16">{t("tasks.plan.intro.what")}</p>
      <p className="text-16">{t("tasks.plan.intro.hide")}</p>
      <p className="text-16 font-bold">{t("tasks.plan.intro.final")}</p>
      <p className="text-14 text-muted">{commonSentence(state)}</p>
      {state.can_start === null ? (
        canWrite ? <p className="text-16">{t("tasks.plan.intro.later")}</p> : null
      ) : open.length === 0 ? (
        <p className="text-16">{t("tasks.plan.intro.none")}</p>
      ) : null}
      {open.length > 0 && isDemo ? <Notice>{t("tasks.plan.intro.demo")}</Notice> : null}
      {open.length > 0 && canWrite ? (
        <div className="flex flex-col gap-3">
          <p className="text-18 font-bold">
            {only ? t(only === "bride" ? "tasks.plan.intro.onlyBride" : "tasks.plan.intro.onlyGroom") : t("tasks.plan.intro.which")}
          </p>
          <div className="flex flex-wrap gap-3">
            {open.map((track) => (
              <ButtonLink
                key={track}
                href={tasksHref({ plan: START_SLUGS[track] })}
                prefetch={false}
                variant={only ? "primary" : "quiet"}
                size="lg"
              >
                {label[track]}
              </ButtonLink>
            ))}
          </div>
        </div>
      ) : null}
    </Card>
  );
}

export async function PlanScreen({
  view,
  step,
  token,
  wedding,
  canWrite,
  unverified,
  isDemo,
  canSeeCosts,
  canSeeInquiries,
}: PlanProps) {
  const here = viewHref(view);
  const failed = (message: string) => (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={wedding.title}>
        <PlanTabs mine />
      </ScreenHead>
      <ErrorState retryHref={here}>{message}</ErrorState>
    </div>
  );

  const tracks = await getTrackState(token, wedding.id);
  if (!tracks.ok) return failed(errorMessage(tracks));
  const state = tracks.data;
  const mine = startedTrack(state);

  if (!mine && step.start && canWrite && state.can_start?.includes(step.start)) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <Head back={here} backLabel={t("common.back")} eyebrow={wedding.title} title={t("tasks.plan.startTitle")}>
          <p className="max-w-lead text-16 text-muted">{t(`tasks.plan.start.lead.${step.start}`)}</p>
        </Head>
        <Card>
          <StartPlanForm wedding={wedding.id} track={step.start} cancelHref={here} alone={!state.two_logins} />
        </Card>
      </div>
    );
  }

  const list = mine ? await listTasks(token, wedding.id, { ...viewQuery(view), track: mine }) : null;
  if (list && !list.ok) {
    // Страница след последната: към първата, заедно с бележката за стореното.
    if (list.status === 404 && view.page > 1) {
      redirect(viewHref({ ...view, page: 1 }, { done: step.code, turn: step.turn }));
    }
    return failed(errorMessage(list));
  }
  const form = mine && canWrite ? { kinds: await kindOptions(), track: mine } : null;
  const firms = await loadFirmData(token, wedding.id, list?.data.results ?? [], {
    canSeeCosts,
    canSeeInquiries,
  });

  const active = isActiveWedding(wedding);
  const waits = active && !state.two_logins && !isDemo && (await invitationWaits(token, wedding.id));

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead eyebrow={wedding.title}>
        <PlanTabs mine />
      </ScreenHead>

      {step.note ? (
        <ActionNote key={step.turn ?? "note"} tone={step.missing ? "warning" : "success"} arrived={step.turn !== undefined}>
          {step.note}
        </ActionNote>
      ) : null}
      {unverified ? <Notice tone="warning">{t("tasks.unverified")}</Notice> : null}
      {firms.inquiriesComplete ? null : <SentFailedNote retryHref={here} />}

      <section aria-labelledby="plan-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 id="plan-title" className="text-26">
            {t("tasks.plan.title")}
          </h2>
          {list && list.data.count > 0 ? <p className="text-14 text-muted">{tn("tasks.count", list.data.count)}</p> : null}
        </div>

        {mine && list ? (
          <>
            <Card tone="tint" padding="sm">
              <p className="text-16 font-bold">{t(`tasks.plan.whose.${mine}`)}</p>
              <p className="text-14">{commonSentence(state)}</p>
              <p className="text-14">{t(`tasks.plan.legend.${mine}`)}</p>
            </Card>
            {active ? <Alone state={state} canWrite={canWrite} waits={waits} started /> : null}
            {form ? (
              <a
                href={`#${ADD_ANCHOR}`}
                className="motion-nudge inline-flex min-h-11 items-center self-start rounded-full border border-main bg-surface px-5 text-14 font-bold text-main no-underline hover:bg-tint"
              >
                {t("tasks.plan.addLink")}
              </a>
            ) : null}
            <Rows
              view={view}
              state={state}
              mine={mine}
              tasks={list.data.results}
              wedding={wedding.id}
              canWrite={canWrite}
              firms={firms}
            />
            <Pagination page={view.page} totalPages={pageCount(list.data.count, PAGE_SIZE)} hrefFor={(page) => viewHref({ ...view, page })} />
          </>
        ) : (
          <>
            {active ? <Alone state={state} canWrite={canWrite} waits={waits} /> : null}
            <Intro state={state} canWrite={canWrite} isDemo={isDemo} />
          </>
        )}
      </section>

      {form ? (
        <section id={ADD_ANCHOR} aria-labelledby="add-task-title" className="flex scroll-mt-4 flex-col gap-4">
          <h2 id="add-task-title" className="text-26">
            {t("tasks.plan.addTitle")}
          </h2>
          <Card>
            <TaskForm
              mode="create"
              wedding={wedding.id}
              kinds={form.kinds}
              myTrack={form.track}
              planTrack={form.track}
              defaultHidden={state.default_private === true}
              alone={!state.two_logins}
              view={viewFields(view)}
            />
          </Card>
        </section>
      ) : null}
    </div>
  );
}

function Rows({
  view,
  state,
  mine,
  tasks,
  wedding,
  canWrite,
  firms,
}: {
  view: TaskView;
  state: TrackState;
  mine: PersonalTrack;
  tasks: Task[];
  wedding: number;
  canWrite: boolean;
  firms: FirmData;
}) {
  if (tasks.length === 0) {
    return (
      <EmptyState title={t("tasks.plan.emptyTitle")}>
        {canWrite ? t("tasks.plan.emptyText") : t("tasks.plan.emptyReadOnly")}
      </EmptyState>
    );
  }
  const alone = !state.two_logins;
  const fields = viewFields(view);
  return (
    <ul className="flex flex-col gap-3">
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          wedding={wedding}
          view={view}
          canWrite={canWrite}
          // „Моят план“ имат само двамата.
          firm={<FirmPart task={task} view={view} data={firms} isCouple canWrite={canWrite} />}
          plan={
            canWrite ? (
              <PrivacySwitch
                wedding={wedding}
                task={task.id}
                hidden={task.is_private}
                mine={mine}
                alone={alone}
                view={fields}
                describedBy={`task-${task.id}-title`}
              />
            ) : (
              <p className="text-14 text-muted">
                <span className="font-bold text-ink">{t(task.is_private ? "tasks.plan.switch.mine" : "tasks.plan.switch.both")}.</span>{" "}
                {visibilityText(mine, task.is_private, alone)}
              </p>
            )
          }
        />
      ))}
    </ul>
  );
}
