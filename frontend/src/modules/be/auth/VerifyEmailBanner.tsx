import { t } from "@/i18n";
import { Notice } from "@/ui";

import { BannerResendForm } from "./BannerResendForm";

// Лентата „Потвърдете имейла си“ — рамката след вход я показва, когато имейлът не е потвърден.
// Казва какво не може до потвърждението и праща писмото пак. За двойка: сватба не се създава
// и не се променя. За фирма: само разглеждане (там няма сватба).

export function VerifyEmailBanner({ email, kind = "personal" }: { email: string; kind?: "personal" | "business" }) {
  return (
    <Notice tone="warning" className="mb-4" title={t("auth.banner.title")} action={<BannerResendForm />}>
      {kind === "business" ? t("auth.banner.textBusiness", { email }) : t("auth.banner.text", { email })}
    </Notice>
  );
}
