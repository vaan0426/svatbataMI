import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { requireUser } from "@/lib/session";
import { SignOutButton } from "@/modules/be/auth/SignOutButton";
import { Badge, Card, PageHeader, type SelectOption } from "@/ui";

import { languageOptions, profileFormValues, type ProfileField } from "./form";
import { ProfileForm } from "./ProfileForm";
import { SignOutEverywhereForm } from "./SignOutEverywhereForm";

// „Профил“ (модул BE): имейлът (само за четене) и дали е потвърден, видът профил,
// личните данни, нова парола по писмо и изход — тук или от всички устройства.
// Пробният профил е само за разглеждане: данните се показват без форма, без „нова парола“
// и без „изход от всички устройства“ (обикновеният изход остава).

/** Личните данни само за четене (пробният профил). */
function ProfileDetails({ values, languages }: { values: Record<ProfileField, string>; languages: SelectOption[] }) {
  const language = languages.find((option) => option.value === values.language)?.label ?? values.language;
  const rows = [
    { label: t("profile.form.firstName"), value: values.first_name },
    { label: t("profile.form.lastName"), value: values.last_name },
    { label: t("profile.form.phone"), value: values.phone },
    { label: t("profile.form.language"), value: language },
  ];
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-col gap-1">
          <dt className="text-13 font-bold text-muted">{row.label}</dt>
          <dd className={row.value ? "font-semibold [overflow-wrap:anywhere]" : "text-muted"}>
            {row.value || t("profile.form.empty")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export async function ProfileScreen() {
  const session = await requireUser(routes.profile);
  const { user } = session;
  const initial = profileFormValues(user);
  const languages = languageOptions(initial.language);
  const readOnly = session.isDemo;

  return (
    <div className="flex flex-col gap-6 pb-8">
      <PageHeader title={t("nav.pages.profile")} lead={t("profile.lead")} className="pb-0 sm:pb-0" />

      <Card as="section">
        <h2 id="account-title" className="text-21">
          {t("profile.account.title")}
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="text-13 font-bold text-muted">{t("profile.account.email")}</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="font-semibold [overflow-wrap:anywhere]">{user.email}</span>
              {user.email_verified ? (
                <Badge tone="success">{t("profile.account.verified")}</Badge>
              ) : (
                <Badge tone="warning">{t("profile.account.notVerified")}</Badge>
              )}
            </dd>
            <dd className="text-13 text-muted">{t("profile.account.emailHint")}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-13 font-bold text-muted">{t("profile.account.kind")}</dt>
            <dd className="font-semibold">
              {session.kind === "business" ? t("profile.account.business") : t("profile.account.personal")}
            </dd>
          </div>
        </dl>
      </Card>

      <Card as="section">
        <h2 id="details-title" className="text-21">
          {t("profile.form.title")}
        </h2>
        {readOnly ? (
          <ProfileDetails values={initial} languages={languages} />
        ) : (
          <ProfileForm initial={initial} languages={languages} />
        )}
      </Card>

      {readOnly ? null : (
        <Card as="section">
          <h2 id="password-title" className="text-21">
            {t("profile.password.title")}
          </h2>
          <p className="text-14 text-muted">{t("profile.password.text")}</p>
          <Link href={routes.forgotPassword} className="inline-flex min-h-11 items-center font-bold underline">
            {t("profile.password.link")}
          </Link>
        </Card>
      )}

      <Card as="section">
        <h2 id="signout-title" className="text-21">
          {t("profile.signOut.title")}
        </h2>
        <div className="flex flex-col gap-3">
          <p className="text-14 text-muted">{t("profile.signOut.hereText")}</p>
          <SignOutButton />
        </div>
        {readOnly ? null : (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <p className="text-14 text-muted">{t("profile.signOut.everywhereText")}</p>
            <SignOutEverywhereForm />
          </div>
        )}
      </Card>
    </div>
  );
}
