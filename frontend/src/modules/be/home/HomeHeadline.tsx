import { t } from "@/i18n";
import { cx, RoseBranch, RoseSprig } from "@/ui";

// Заглавието на началната страница (едно изречение, краят е в курсив), надписът над него и
// уводът. В ден без сватба стоят в горната част; когато горе е двойката на деня — под
// търсачката, между две нарисувани рози.

export function HomeEyebrow({ className }: { className?: string }) {
  return (
    <p className={cx("text-14 font-extrabold text-balance uppercase tracking-[0.1em] text-rose", className)}>{t("home.hero.eyebrow")}</p>
  );
}

export function HomeTitle({ as: Heading = "h1" }: { as?: "h1" | "h3" }) {
  return (
    <Heading className="font-display text-hero font-semibold text-balance text-ink">
      {t("home.hero.title")} <em className="text-main">{t("home.hero.titleAccent")}</em>
    </Heading>
  );
}

export function HomeLead() {
  return <p className="max-w-[640px] text-16 text-pretty text-muted sm:text-18">{t("home.hero.lead")}</p>;
}

export function HomeHeadline({ as }: { /** h3 — само за мострата на /vizia. */ as?: "h1" | "h3" }) {
  return (
    <div className="relative flex flex-col items-center gap-4 text-center lg:min-h-[270px] lg:justify-center lg:px-[230px]">
      <RoseSprig className="h-auto w-52 lg:hidden" />
      <RoseBranch className="absolute left-0 top-0 hidden w-[190px] lg:block" />
      <RoseBranch flip className="absolute right-0 top-0 hidden w-[190px] lg:block" />
      <HomeEyebrow />
      <HomeTitle as={as} />
      <HomeLead />
    </div>
  );
}
