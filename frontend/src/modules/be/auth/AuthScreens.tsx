import Link from "next/link";
import { Suspense } from "react";

import { t } from "@/i18n";
import { getCategories, getSiteStatus } from "@/lib/api";
import { offeredKinds } from "@/lib/categories";
import { routes } from "@/lib/routes";
import { firstPageFor, getSession } from "@/lib/session";
import { ButtonLink, Notice } from "@/ui";

import { draftWasSent, readDraftToSave } from "../../mg/setup/draft";

import { AuthShell, AuthSwitch } from "./AuthShell";
import { PASSWORD_CHANGED_NOTICE } from "./authForms";
import { DemoSignIn } from "./DemoSignIn";
import { ForgotPasswordForm } from "./ForgotPasswordForm";
import { readPendingEmail } from "./pendingEmail";
import { RegisterForm } from "./RegisterForm";
import { ResendForm } from "./ResendForm";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { SignInForm } from "./SignInForm";
import { VerifyEmailForm } from "./VerifyEmailForm";

// Екраните на входа и регистрацията (модул BE). Страниците в src/app само ги подреждат.

/**
 * Честната бележка, когато сървърът още не праща писма: регистрацията и новата парола
 * не могат да се довършат. Препраща към пробния профил само ако той наистина се предлага.
 * Проверката може да чака заспалия сървър — затова е в <Suspense> и формата не я чака.
 */
export async function MailOffNotice({ about }: { about: "register" | "forgot" }) {
  const status = await getSiteStatus();
  if (status.mail) return null;
  return (
    <Notice tone="warning">
      {about === "register" ? t("auth.mailOff.register") : t("auth.mailOff.forgot")}
      {status.demo ? ` ${t("auth.mailOff.tryDemo")}` : null}
    </Notice>
  );
}

function MailOff({ about }: { about: "register" | "forgot" }) {
  return (
    <Suspense fallback={null}>
      <MailOffNotice about={about} />
    </Suspense>
  );
}

/**
 * /vhod — вход; под него „Разгледайте с пробен профил“, когато сървърът го предлага.
 * Проверката може да чака заспалия сървър — затова е в <Suspense> и входът не я чака.
 */
export function SignInScreen({
  next,
  notice,
  withAnswers = false,
}: {
  next: string | null;
  notice: string | null;
  withAnswers?: boolean;
}) {
  return (
    <AuthShell
      title={t("nav.pages.signIn")}
      lead={t("auth.signIn.lead")}
      aside={
        <>
          <AuthSwitch question={t("auth.signIn.noAccount")}>
            <Link href={routes.register}>{t("auth.signIn.toRegister")}</Link>
          </AuthSwitch>
          <Suspense fallback={null}>
            <DemoSignIn next={next} />
          </Suspense>
        </>
      }
    >
      {notice === PASSWORD_CHANGED_NOTICE ? <Notice tone="success">{t("auth.signIn.passwordChanged")}</Notice> : null}
      {next && !withAnswers && notice !== PASSWORD_CHANGED_NOTICE ? <Notice tone="info">{t("auth.signIn.nextNotice")}</Notice> : null}
      <SignInForm next={next} withAnswers={withAnswers} />
    </AuthShell>
  );
}

// Колко чакаме списъка с видовете фирми. Обикновено идва от пазеното; при заспал сървър
// изборът „Какво предлагате“ не бива да чака цялото събуждане — показва трите общи групи.
const KINDS_WAIT_MS = 5_000;

/**
 * /registracia; defaultKind — избраният в началото вид профил (от адреса). Формата има key:
 * връзката „Регистрирайте фирма“ остава на същата страница и формата трябва да започне наново.
 * withAnswers не влиза в key: без JavaScript отказът връща страницата наново, вече без отметката,
 * и с друг key съобщението и написаното биха се загубили.
 */
export function RegisterScreen({
  defaultKind = "personal",
  withAnswers = false,
}: { defaultKind?: "personal" | "business"; withAnswers?: boolean } = {}) {
  // Без await: формата се показва веднага, а списъка го чака само „За фирма“. С отговори за
  // сватбата се прави само личен профил и списъкът не се пита.
  const firmKinds = withAnswers
    ? null
    : getCategories({ timeoutMs: KINDS_WAIT_MS }).then((kinds) => (kinds.ok ? offeredKinds(kinds.data) : null));
  return (
    <AuthShell
      title={t("nav.pages.register")}
      lead={t(withAnswers ? "answers.register.lead" : "auth.register.lead")}
      aside={
        <AuthSwitch question={t("auth.register.haveAccount")}>
          <Link href={routes.signIn}>{t("auth.register.toSignIn")}</Link>
        </AuthSwitch>
      }
    >
      <MailOff about="register" />
      <RegisterForm
        key={defaultKind}
        defaultKind={defaultKind}
        firmKinds={firmKinds}
        withAnswers={withAnswers}
      />
    </AuthShell>
  );
}

/** /proveri-poshtata — след регистрация. Имейлът идва от кратката бисквитка, не от адреса. */
export async function CheckEmailScreen() {
  const email = await readPendingEmail();
  // Само когато отговорите наистина са тръгнали с тази регистрация, не при самото желание.
  const answers = (await readDraftToSave()) !== null && (await draftWasSent());
  return (
    <AuthShell title={t("nav.pages.checkEmail")}>
      <MailOff about="register" />
      <div className="flex flex-col gap-3 text-16">
        <p className="font-bold">
          {email ? t("auth.checkEmail.sentTo", { email }) : t("auth.checkEmail.sentGeneric")}
        </p>
        <p>{t("auth.checkEmail.linkAsksPassword")}</p>
        {answers ? <p>{t("answers.checkEmail")}</p> : null}
        <p>{t("auth.checkEmail.validity")}</p>
        <p className="text-14 text-muted">{t("auth.checkEmail.spam")}</p>
      </div>
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <h2 className="text-18">{t("auth.checkEmail.resendTitle")}</h2>
        <ResendForm knownEmail={Boolean(email)} />
      </div>
    </AuthShell>
  );
}

/** /zabravena-parola */
export function ForgotPasswordScreen() {
  return (
    <AuthShell
      title={t("nav.pages.forgotPassword")}
      lead={t("auth.forgot.lead")}
      aside={
        <p className="text-14">
          <Link href={routes.signIn} className="inline-flex min-h-11 items-center">
            {t("auth.forgot.backToSignIn")}
          </Link>
        </p>
      }
    >
      <MailOff about="forgot" />
      <ForgotPasswordForm />
    </AuthShell>
  );
}

/** /verify-email?token=… — връзката от писмото. */
export async function VerifyEmailScreen({ token }: { token: string | null }) {
  const session = await getSession();
  const email = session?.user.email ?? null;
  if (!token) {
    return (
      <AuthShell title={t("nav.pages.verifyEmail")}>
        <Notice tone="info">{t("auth.verify.noToken")}</Notice>
        <ResendForm defaultEmail={email} />
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t("nav.pages.verifyEmail")} lead={t("auth.verify.lead")}>
      <VerifyEmailForm
        token={token}
        signedInHref={session ? firstPageFor({ account_kind: session.kind }) : null}
        signInHref={routes.signIn}
        email={email}
      />
    </AuthShell>
  );
}

/** /reset-password?token=… — връзката от писмото за нова парола. */
export function ResetPasswordScreen({ token }: { token: string | null }) {
  if (!token) {
    return (
      <AuthShell title={t("nav.pages.resetPassword")}>
        <Notice tone="info">{t("auth.reset.noToken")}</Notice>
        <div>
          <ButtonLink href={routes.forgotPassword} variant="quiet">
            {t("auth.reset.askAgain")}
          </ButtonLink>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t("nav.pages.resetPassword")} lead={t("auth.reset.lead")}>
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
