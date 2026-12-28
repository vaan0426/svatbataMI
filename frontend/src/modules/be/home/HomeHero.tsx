import { t } from "@/i18n";
import { Container } from "@/ui";

// Горният блок на началната страница: меко розов, златна пилюла, едно заглавие в цвета на акцента,
// кратък увод и двете преплетени халки с ромба от образеца. Отдолу оставя място
// за търсачката, която се качва върху него.

function HeroRings({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 320 220" className={className} fill="none">
      <circle cx="120" cy="118" r="82" className="stroke-gold" strokeWidth="7" />
      <circle cx="204" cy="118" r="82" className="stroke-main" strokeWidth="7" />
      <path d="M120 14 l14 16 -14 16 -14 -16 z" className="fill-gold" />
    </svg>
  );
}

export function HomeHero() {
  return (
    <section className="bg-tint pb-24 pt-10 sm:pb-28 sm:pt-16">
      <Container className="flex flex-wrap items-center gap-10">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col items-start gap-5">
          <p className="rounded-full bg-gold px-3.5 py-1.5 text-13 font-bold tracking-[0.04em] text-ink">
            {t("home.hero.eyebrow")}
          </p>
          <h1 className="text-hero text-balance">{t("home.hero.title")}</h1>
          <p className="max-w-lead text-18 text-muted">{t("home.hero.lead")}</p>
        </div>
        <HeroRings className="hidden h-auto max-w-[340px] flex-[1_1_240px] sm:block" />
      </Container>
    </section>
  );
}
