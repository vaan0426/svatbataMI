import { t } from "@/i18n";
import { signOutAction } from "@/lib/session/actions";
import { SubmitButton, type ButtonVariant } from "@/ui";

// Бутонът „Изход“ в горната лента: форма с POST към Server Action — изходът никога не е GET.
// Маха бисквитките на входа и води към началото.

export function SignOutButton({ variant = "quiet", className }: { variant?: ButtonVariant; className?: string }) {
  return (
    <form action={signOutAction} className={className}>
      <SubmitButton variant={variant}>{t("nav.signOut")}</SubmitButton>
    </form>
  );
}
