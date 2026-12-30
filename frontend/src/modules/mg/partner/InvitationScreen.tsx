import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { lettersAreSent, lookAtInvitation, type InvitationLook } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { invitationPath, routes, signInHref } from "@/lib/routes";
import { getAccessToken, getSessionState } from "@/lib/session";
import { ButtonLink, buttonClasses, ErrorState, Notice } from "@/ui";

import { AuthShell } from "../../be/auth/AuthShell";
import { ResendForm } from "../../be/auth/ResendForm";

import { AcceptForm } from "./AcceptForm";
import { signOutForInvitationAction } from "./actions";
import { MissingInvitation } from "./MissingInvitation";
import { withTitle } from "./view";

// Страницата на връзката от поканата (/zaedno/…, модул MG). Преди „ready“ на нея няма нищо за
// сватбата: нито имена, нито град или дата, нито имейлът, на който е поканата.

const LINK = /^[0-9a-f]{64}$/;

function Shell({ children }: { children: ReactNode }) {
  return (
    <AuthShell title={t("partner.page.title")}>
      <div className="flex flex-col gap-4 text-16">{children}</div>
    </AuthShell>
  );
}

function SignOut({ link }: { link: string }) {
  return (
    <form action={signOutForInvitationAction}>
      <input type="hidden" name="link" value={link} />
      <button type="submit" className={buttonClasses("primary")}>
        {t("partner.page.signOut")}
      </button>
    </form>
  );
}

function ToMyWedding() {
  return (
    <div>
      <ButtonLink href={routes.myWedding} prefetch={false} variant="quiet">
        {t("partner.page.toMyWedding")}
      </ButtonLink>
    </div>
  );
}

function Ready({ found, link }: { found: Extract<InvitationLook, { state: "ready" }>; link: string }) {
  const { name, email } = found.inviter;
  const title = found.wedding.title;
  const date = formatDate(found.wedding.date);
  return (
    <Shell>
      <p className="font-bold">
        {name
          ? withTitle("partner.page.invites", "partner.page.invitesPlain", title, { name, email })
          : withTitle("partner.page.invitesNoName", "partner.page.invitesNoNamePlain", title, { email })}
      </p>
      {date ? <p>{t("partner.page.date", { date })}</p> : null}
      {found.blocked ? (
        <>
          <Notice tone="warning">{t(`partner.page.blocked.${found.blocked}`)}</Notice>
          <ToMyWedding />
        </>
      ) : (
        <>
          <p>{t("partner.page.what")}</p>
          <p>{t("partner.page.theySee")}</p>
          <p>{t("partner.page.mayLeave")}</p>
          <p>{t("partner.page.until", { date: formatDateTime(found.expires_at) ?? "" })}</p>
          {found.own_wedding ? (
            <Notice tone="warning">
              <p>{withTitle("partner.page.ownWedding", "partner.page.ownWeddingPlain", found.own_wedding.title)}</p>
              <p>{t("partner.page.ownInvitation")}</p>
            </Notice>
          ) : null}
          <p className="text-14 text-muted">{t("partner.page.stranger")}</p>
          <AcceptForm link={link} />
        </>
      )}
    </Shell>
  );
}

export async function InvitationScreen({ link }: { link: string }) {
  if (!LINK.test(link)) return <MissingInvitation />;
  const state = await getSessionState();
  if (state.status === "unavailable") {
    return (
      <Shell>
        <ErrorState retryHref={invitationPath(link)}>{errorMessage(state.failure)}</ErrorState>
      </Shell>
    );
  }
  const session = state.status === "signed-in" ? state.session : null;
  // Пробният профил не може да праща нищо: пита се без вход, само за да се знае, че връзката важи.
  const access = session && !session.isDemo ? await getAccessToken() : null;
  let result = await lookAtInvitation(access, link);
  // Стар вход, който сървърът вече не приема.
  if (!result.ok && result.status === 401 && access) result = await lookAtInvitation(null, link);
  if (!result.ok) {
    if (result.status === 404) return <MissingInvitation />;
    return (
      <Shell>
        <ErrorState retryHref={invitationPath(link)}>{errorMessage(result)}</ErrorState>
      </Shell>
    );
  }
  if (session?.isDemo) {
    return (
      <Shell>
        <p>{t("partner.page.demo")}</p>
        <div>
          <SignOut link={link} />
        </div>
      </Shell>
    );
  }

  const found = result.data;
  switch (found.state) {
    case "ready":
      return <Ready found={found} link={link} />;
    case "own":
      return (
        <Shell>
          <p>{t("partner.page.own")}</p>
          <ToMyWedding />
        </Shell>
      );
    case "business":
    case "other_address":
      return (
        <Shell>
          <p>{t(found.state === "business" ? "partner.page.business" : "partner.page.otherAddress")}</p>
          <div>
            <SignOut link={link} />
          </div>
        </Shell>
      );
    case "not_confirmed": {
      const letters = await lettersAreSent();
      return (
        <Shell>
          {letters ? (
            <>
              <p>{t("partner.page.notConfirmed")}</p>
              <ResendForm defaultEmail={session?.user.email ?? null} />
            </>
          ) : (
            <Notice tone="warning">{t("partner.page.notConfirmedLettersOff")}</Notice>
          )}
        </Shell>
      );
    }
    default: {
      const letters = await lettersAreSent();
      return (
        <Shell>
          <p>{t("partner.page.signIn")}</p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={signInHref(invitationPath(link))} prefetch={false}>
              {t("partner.page.signInAction")}
            </ButtonLink>
            {letters ? (
              <ButtonLink href={routes.register} variant="quiet">
                {t("partner.page.registerAction")}
              </ButtonLink>
            ) : null}
          </div>
          <p className="text-14 text-muted">{t(letters ? "partner.page.register" : "partner.page.registerLettersOff")}</p>
          <p className="text-14 text-muted">{t("partner.page.otherPerson")}</p>
        </Shell>
      );
    }
  }
}
