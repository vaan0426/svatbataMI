import Link from "next/link";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getProgramme, getProgrammeViewerTrack } from "@/lib/api";
import type { Programme, ProgrammeBlock, ProgrammeWedding } from "@/lib/api/programme";
import { formatDate } from "@/lib/format";
import { basicsPath, programmeHref, programmePrintHref, routes } from "@/lib/routes";
import { ButtonLink, Card, EmptyState, ErrorState, Icon, Notice, PageHeader } from "@/ui";

import { monthText, whenSentence } from "../wedding/when";
import { requireProgramme } from "./access";
import { BlockForm, type HideChoice } from "./BlockForm";
import { DeleteStep } from "./DeleteStep";
import { blockFormValues, partFormValues } from "./form";
import { DoneNotice, MoveProvider } from "./MoveButtons";
import { PartCard } from "./PartCard";
import { PartForm } from "./PartForm";
import { addPartHref, readDone, readStep, type Query, type Step } from "./steps";
import {
  blockTime,
  findBlock,
  findPart,
  hasMovable,
  hasSurprise,
  kindLabel,
  kindName,
  partOptions,
  PROGRAMME_KINDS,
  quoted,
} from "./view";

// „Програма на деня“ (модул MG): частите на сватбения ден, редовете им по часове и стъпките за
// добавяне, промяна и триене. Редът, припокриванията и „Изненада“ идват от сървъра.

// Заглавието на стъпка носи и име, написано от човека — дълга дума без интервали се пренася.
function Head({ title, back, backLabel, children }: { title: string; back: string; backLabel: string; children?: ReactNode }) {
  return (
    <div>
      <Link href={back} prefetch={false} className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-bold underline">
        <Icon name="back" className="size-[18px]" />
        <span>{backLabel}</span>
      </Link>
      <PageHeader title={title} className="pb-0 pt-2 [overflow-wrap:anywhere] sm:pb-0 sm:pt-2">
        {children}
      </PageHeader>
    </div>
  );
}

function StepScreen({ title, unverified, children }: { title: string; unverified: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <Head back={programmeHref} backLabel={t("nav.pages.programme")} title={title} />
      {unverified ? <Notice tone="warning">{t("programme.unverified")}</Notice> : null}
      {children}
    </div>
  );
}

/** Отметката „Изненада“: за кого е, защо я няма или че не успяхме да проверим. */
async function hideChoice(token: string, wedding: number): Promise<HideChoice> {
  const result = await getProgrammeViewerTrack(token, wedding);
  if (!result.ok) return { kind: "unknown" };
  const { my_track: mine, two_logins: twoLogins } = result.data;
  if (!mine) return { kind: "noTrack" };
  return { kind: "ask", side: mine === "bride" ? "groom" : "bride", oneLogin: !twoLogins };
}

/** Фирмата, която отговаря за реда; име, писано на ръка, си стои в полето. */
function leadFirm(block: ProgrammeBlock): string | undefined {
  return block.lead && !block.lead_name ? quoted(block.lead.name) : undefined;
}

/**
 * Екранът на една стъпка. null — стъпката не важи за тази програма (няма такъв ред, скрит е от
 * този човек): тогава се показва самата програма.
 */
async function stepScreen(step: Step, programme: Programme, token: string, wedding: number, unverified: boolean) {
  const screen = (title: string, children: ReactNode) => (
    <StepScreen title={title} unverified={unverified}>
      {children}
    </StepScreen>
  );
  switch (step.type) {
    case "addPart":
      return screen(
        t("programme.part.addTitle"),
        <Card>
          <PartForm mode="create" wedding={wedding} initial={step.kind ? { kind: step.kind } : undefined} />
        </Card>,
      );
    case "editPart": {
      const event = findPart(programme, step.part);
      if (!event) return null;
      return screen(
        t("programme.part.editTitle"),
        <Card>
          <PartForm mode="edit" wedding={wedding} part={event.id} initial={partFormValues(event)} />
        </Card>,
      );
    }
    case "removePart": {
      const event = findPart(programme, step.part);
      if (!event || hasSurprise(event)) return null;
      const name = quoted(kindLabel(event));
      return screen(
        t("programme.remove.partTitle", { name }),
        <DeleteStep
          kind="part"
          wedding={wedding}
          id={event.id}
          text={
            event.blocks.length === 0
              ? t("programme.remove.partEmpty")
              : t("programme.remove.partWith", { rows: tn("programme.count.rows", event.blocks.length) })
          }
        />,
      );
    }
    case "addBlock": {
      const event = findPart(programme, step.part);
      if (!event) return null;
      const hide = await hideChoice(token, wedding);
      return screen(
        t("programme.block.addTitle", { part: quoted(kindLabel(event)) }),
        <Card>
          <BlockForm mode="create" wedding={wedding} part={event.id} hide={hide} />
        </Card>,
      );
    }
    case "editBlock": {
      const found = findBlock(programme, step.block);
      if (!found || found.block.is_surprise) return null;
      const hide = await hideChoice(token, wedding);
      const parts = programme.events.length > 1 ? partOptions(programme) : undefined;
      return screen(
        t("programme.block.editTitle"),
        <Card>
          <BlockForm
            mode="edit"
            wedding={wedding}
            block={found.block.id}
            parts={parts}
            initial={blockFormValues(found.block)}
            hide={hide}
            leadFirm={leadFirm(found.block)}
          />
        </Card>,
      );
    }
    case "removeBlock": {
      const found = findBlock(programme, step.block);
      if (!found || found.block.is_surprise) return null;
      const name = quoted(found.block.title);
      return screen(
        t("programme.remove.blockTitle", { name }),
        <DeleteStep
          kind="block"
          wedding={wedding}
          id={found.block.id}
          text={t("programme.remove.blockText", { name, time: blockTime(found.block) })}
        />,
      );
    }
  }
}

/** Празна програма: какво е екранът и с коя от частите на сървъра може да се започне. */
function EmptyProgramme({ canWrite }: { canWrite: boolean }) {
  return (
    <EmptyState
      title={t("programme.empty.title")}
      action={
        canWrite ? (
          <div className="flex flex-col items-center gap-3">
            <p className="text-14 font-bold">{t("programme.empty.start")}</p>
            <ul className="flex flex-wrap justify-center gap-2">
              {PROGRAMME_KINDS.map((kind) => (
                <li key={kind}>
                  <ButtonLink href={addPartHref(kind)} prefetch={false} variant="quiet">
                    {kindName(kind)}
                  </ButtonLink>
                </li>
              ))}
            </ul>
          </div>
        ) : null
      }
    >
      {t(canWrite ? "programme.empty.text" : "programme.empty.textReadOnly")}
    </EmptyState>
  );
}

function DateNote({ wedding, canWrite }: { wedding: ProgrammeWedding; canWrite: boolean }) {
  const month = monthText(wedding);
  return (
    <Notice
      tone="info"
      action={
        canWrite ? (
          <Link href={basicsPath} prefetch={false} className="inline-flex min-h-11 items-center font-bold underline">
            {t("programme.setDate")}
          </Link>
        ) : null
      }
    >
      {wedding.date_form
        ? t("programme.notChosen", { when: whenSentence(wedding) })
        : month
          ? t("programme.monthOnly", { month })
          : t("programme.noDate")}
    </Notice>
  );
}

export async function ProgrammeScreen({ query }: { query: Query }) {
  const access = await requireProgramme();
  const toWedding = { back: routes.myWedding, backLabel: t("programme.back") };
  const failed = (message: string) => (
    <div className="flex flex-col gap-6 pb-8">
      <Head {...toWedding} title={t("nav.pages.programme")} />
      <ErrorState retryHref={programmeHref}>{message}</ErrorState>
    </div>
  );
  if (!access.ok) return failed(errorMessage(access.failure));

  const { token, wedding, couple, canWrite, unverified, session } = access;
  const result = await getProgramme(token, wedding.id);
  if (!result.ok) return failed(errorMessage(result));
  const programme = result.data;

  // Помощниците и пробният профил нямат стъпки за запис: адресът им показва самата програма.
  const step = canWrite ? readStep(query) : null;
  if (step) {
    const screen = await stepScreen(step, programme, token, wedding.id, unverified);
    if (screen) return screen;
  }

  const done = readDone(query);
  const weddingDay = wedding.date && !wedding.date_month_only ? wedding.date : null;
  const hasParts = programme.events.length > 0;

  return (
    <MoveProvider>
      <div className="flex flex-col gap-6 pb-8">
        <Head {...toWedding} title={t("nav.pages.programme")}>
          <p className="max-w-lead text-16 text-muted">{t("programme.lead")}</p>
          <p className="text-14 font-bold [overflow-wrap:anywhere]">{t("programme.wedding", { name: wedding.title })}</p>
          {weddingDay ? <p className="text-14">{t("programme.weddingDay", { date: formatDate(weddingDay) ?? weddingDay })}</p> : null}
          {hasParts ? <p className="text-14 text-muted">{t("programme.dayRule")}</p> : null}
        </Head>

        {done ? <DoneNotice>{done}</DoneNotice> : null}
        {unverified ? <Notice tone="warning">{t("programme.unverified")}</Notice> : null}
        {!couple && !session.isDemo ? <Notice>{t("programme.readOnly")}</Notice> : null}
        {weddingDay ? null : <DateNote wedding={wedding} canWrite={canWrite} />}

        {hasParts ? (
          <>
            <div>
              <ButtonLink href={programmePrintHref} prefetch={false} variant="quiet">
                {t("programme.print")}
              </ButtonLink>
            </div>
            {canWrite && hasMovable(programme) ? <p className="text-14 text-muted">{t("programme.move.help")}</p> : null}
            <ul className="flex flex-col gap-6">
              {programme.events.map((event) => (
                <PartCard key={event.id} wedding={wedding.id} weddingDay={weddingDay} event={event} canWrite={canWrite} />
              ))}
            </ul>
            {canWrite ? (
              <div>
                <ButtonLink href={addPartHref()} prefetch={false} size="lg">
                  {t("programme.part.add")}
                </ButtonLink>
              </div>
            ) : null}
          </>
        ) : (
          <EmptyProgramme canWrite={canWrite} />
        )}
      </div>
    </MoveProvider>
  );
}
