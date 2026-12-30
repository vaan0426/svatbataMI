import type { ReactNode } from "react";

import { t } from "@/i18n";
import { getJoinedPartner, getOwnerPartner, lettersAreSent, type OwnerPartnerState } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PARTNER_STEPS } from "@/lib/routes";
import { ButtonLink, Card, Notice } from "@/ui";

import { CopyLink } from "./CopyLink";
import { InviteForm } from "./InviteForm";
import { ConfirmStep, SendAgain } from "./PartnerButtons";
import { PARTNER_ANCHOR, readStep, stepOf, withTitle, type Query } from "./view";

// „Планирайте заедно“ в „Моята сватба“ (модул MG): поканата към другия от двойката и после кой с
// кого планира. Само за двамата — помощникът не го вижда. Пробният профил чете какво е това, без
// форми. Какво може, решава сървърът; тук се казва само вярното за положението.

interface Props {
  token: string;
  wedding: number;
  role: "owner" | "partner";
  query: Query;
  demo: boolean;
  verified: boolean;
  passed: boolean;
  /** Своя сватба на другия, която не се показва, докато планира тук. */
  ownTitle?: string | null;
}

function Block({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="partner-title" className="flex flex-col gap-4">
      <h2 id="partner-title" className="text-26">
        {t("partner.block.title")}
      </h2>
      <Card>{children}</Card>
    </section>
  );
}

function Anchored({ children }: { children: ReactNode }) {
  return (
    <div id={PARTNER_ANCHOR} className="scroll-mt-4">
      {children}
    </div>
  );
}

function Confirm({ title, text, step }: { title: string; text: string; step: "withdraw" | "remove" | "leave" }) {
  return (
    <>
      <h3 className="text-21 font-bold [overflow-wrap:anywhere]">{title}</h3>
      <p className="text-16">{text}</p>
      <ConfirmStep step={step} />
    </>
  );
}

function StepLink({ step, label }: { step: (typeof PARTNER_STEPS)[keyof typeof PARTNER_STEPS]; label: string }) {
  return (
    <div>
      <ButtonLink href={stepOf(step)} prefetch={false} variant="quiet">
        {label}
      </ButtonLink>
    </div>
  );
}

function Invite({ state, letters }: { state: OwnerPartnerState; letters: boolean }) {
  return (
    <>
      {state.state === "expired" && state.invitation ? (
        <Notice tone="warning">{t("partner.invite.expired", { email: state.invitation.email })}</Notice>
      ) : null}
      {state.state === "ended" ? <Notice>{t("partner.invite.ended")}</Notice> : null}
      <p className="text-16">{t("partner.invite.lead")}</p>
      <h3 className="text-18 font-bold">{t("partner.invite.whatTitle")}</h3>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-16">
        <li>{t("partner.invite.shared")}</li>
        <li>{t("partner.invite.before")}</li>
        <li>{t("partner.invite.hidden")}</li>
        <li>{t("partner.invite.you")}</li>
      </ul>
      <p className="text-16 font-bold">{t("partner.invite.surprise")}</p>
      <p className="text-16">{t("partner.invite.surpriseLimits")}</p>
      {state.sends_left > 0 ? (
        <>
          {letters ? null : <Notice tone="warning">{t("partner.invite.lettersOff")}</Notice>}
          <InviteForm letters={letters} />
        </>
      ) : (
        <Notice>{t("partner.invite.noneLeft")}</Notice>
      )}
    </>
  );
}

const together = (name: string, passed: boolean) => t(passed ? "partner.joined.withPassed" : "partner.joined.with", { name });

async function ownerContent({ token, wedding, query, verified, passed }: Props): Promise<ReactNode> {
  const result = await getOwnerPartner(token, wedding);
  if (!result.ok) return <Notice tone="warning">{t("partner.block.loadFailed")}</Notice>;
  const state = result.data;
  const step = readStep(query);

  if (state.state === "joined" && state.partner) {
    const name = state.partner.name || state.partner.email;
    if (step === PARTNER_STEPS.remove) {
      return <Confirm title={t("partner.joined.removeTitle", { name })} text={t("partner.joined.removeText")} step="remove" />;
    }
    return (
      <>
        <p className="text-21 font-bold [overflow-wrap:anywhere]">{together(name, passed)}</p>
        <p className="text-14 text-muted [overflow-wrap:anywhere]">
          {t("partner.joined.since", { email: state.partner.email, date: formatDateTime(state.partner.since) ?? "" })}
        </p>
        <StepLink step={PARTNER_STEPS.remove} label={t("partner.joined.remove")} />
      </>
    );
  }

  const closed = passed || state.blocked === "wedding_passed";
  if (state.state === "waiting" && state.invitation) {
    const invitation = state.invitation;
    if (step === PARTNER_STEPS.withdraw) {
      return (
        <Confirm
          title={t("partner.waiting.withdrawTitle")}
          text={t(closed ? "partner.waiting.withdrawPassedText" : "partner.waiting.withdrawText")}
          step="withdraw"
        />
      );
    }
    const letters = closed ? false : await lettersAreSent();
    return (
      <>
        {closed ? (
          <Notice tone="warning">{t("partner.block.passed")}</Notice>
        ) : (
          <>
            <p className="text-16 [overflow-wrap:anywhere]">
              {t("partner.waiting.text", { email: invitation.email, date: formatDateTime(invitation.expires_at) ?? "" })}
            </p>
            {invitation.link ? (
              <CopyLink
                link={invitation.link}
                hint={t(letters ? "partner.waiting.linkHint" : "partner.waiting.linkHintNoLetters")}
              />
            ) : null}
            {letters && verified ? (
              state.sends_left > 0 ? (
                <SendAgain />
              ) : (
                <p className="text-14 text-muted">{t("partner.waiting.noneLeft")}</p>
              )
            ) : null}
          </>
        )}
        <StepLink step={PARTNER_STEPS.withdraw} label={t("partner.waiting.withdraw")} />
      </>
    );
  }

  // Минала сватба без втори човек: няма какво да се покаже.
  if (closed) return null;
  if (state.blocked === "partner_elsewhere") return <p className="text-16">{t("partner.block.elsewhere")}</p>;
  if (!verified) return <Notice tone="warning">{t("partner.block.unverified")}</Notice>;
  return <Invite state={state} letters={await lettersAreSent()} />;
}

async function partnerContent({ token, wedding, query, passed, ownTitle }: Props): Promise<ReactNode> {
  const result = await getJoinedPartner(token, wedding);
  if (!result.ok) return <Notice tone="warning">{t("partner.block.loadFailed")}</Notice>;
  const { owner, since } = result.data;
  if (readStep(query) === PARTNER_STEPS.leave) {
    return (
      <Confirm
        title={t("partner.joined.leaveTitle")}
        text={t(passed ? "partner.joined.leavePassedText" : "partner.joined.leaveText")}
        step="leave"
      />
    );
  }
  return (
    <>
      <p className="text-21 font-bold [overflow-wrap:anywhere]">
        {together(owner.name || owner.email, passed)}
      </p>
      <p className="text-14 text-muted [overflow-wrap:anywhere]">
        {t("partner.joined.since", { email: owner.email, date: formatDateTime(since) ?? "" })}
      </p>
      {ownTitle ? <p className="text-16">{withTitle("partner.joined.own", "partner.joined.ownPlain", ownTitle)}</p> : null}
      <StepLink step={PARTNER_STEPS.leave} label={t("partner.joined.leave")} />
    </>
  );
}

/** Вика се направо (не като елемент), както SummaryBlock. */
export async function PartnerBlock(props: Props): Promise<ReactNode> {
  // Пробният профил нищо не пита и нищо не праща.
  const content = props.demo ? (
    props.role === "owner" ? <p className="text-16">{t("partner.block.demo")}</p> : null
  ) : props.role === "owner" ? (
    await ownerContent(props)
  ) : (
    await partnerContent(props)
  );
  return content ? (
    <Anchored>
      <Block>{content}</Block>
    </Anchored>
  ) : null;
}
