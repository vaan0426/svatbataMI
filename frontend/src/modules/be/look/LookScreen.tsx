import type { ReactNode } from "react";

import { t, type MessageKey } from "@/i18n";
import { openCategories } from "@/lib/categories";
import { MODULE_CODES, MODULES, moduleColorName, moduleInternalName, moduleName } from "@/lib/modules";
import { routes } from "@/lib/routes";
import { THEME_KEYS } from "@/lib/themes";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  Chip,
  ComingSoon,
  Container,
  DemoMark,
  DemoNotice,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KindChip,
  Logo,
  ModuleSign,
  Notice,
  PageHeader,
  Pagination,
  PasswordInput,
  PlanMark,
  RadioCards,
  Select,
  Skeleton,
  Spinner,
  Textarea,
  cx,
} from "@/ui";

import { MENU_ITEM_ACTIVE_CLASSES, MENU_ITEM_CLASSES } from "../frame/AccountMenu";

import { BRAND_COLORS, CONTROL_COLORS, isLight, RADII, STATE_COLORS, TYPE_SCALE, type Swatch } from "./palette";

// /vizia — цялата визия на една страница, за „да“ или „сменете“ от собственика (модул FE;
// екранът е в be/look, защото FE няма папка). Тук И САМО ТУК се виждат съкращенията на модулите.
// „Предложение“ носи всичко, което го няма в образеца на екраните (design_map.json): цветовете
// за състояния, рамката на полетата, грешка и спряно поле, бележките, празно/грешка/зареждане,
// страниците, фокусът, имената на модулите на сайта, темите по роли и широчините.

const SECTIONS: Array<{ id: string; title: MessageKey }> = [
  { id: "cvetove", title: "look.sections.colors" },
  { id: "temi", title: "look.sections.themes" },
  { id: "sastoyaniya", title: "look.sections.states" },
  { id: "bukvi", title: "look.sections.type" },
  { id: "forma", title: "look.sections.shapes" },
  { id: "butoni", title: "look.sections.buttons" },
  { id: "poleta", title: "look.sections.fields" },
  { id: "karti", title: "look.sections.cards" },
  { id: "chipove", title: "look.sections.chips" },
  { id: "plan", title: "look.sections.plan" },
  { id: "belezhki", title: "look.sections.notices" },
  { id: "prazno", title: "look.sections.statesUi" },
  { id: "stranici", title: "look.sections.paging" },
  { id: "fokus", title: "look.sections.focus" },
  { id: "logo", title: "look.sections.logo" },
  { id: "moduli", title: "look.sections.modules" },
  { id: "shirini", title: "look.sections.layout" },
];

const PAGING_TOTAL = 12;

function ProposalBadge() {
  return <Badge tone="gold">{t("look.proposal")}</Badge>;
}

function Section({
  id,
  title,
  lead,
  proposal = false,
  children,
}: {
  id: string;
  title: MessageKey;
  lead?: string;
  proposal?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="flex scroll-mt-4 flex-col gap-4 border-t border-line pt-8">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={`${id}-h`} className="text-26 sm:text-34">
            {t(title)}
          </h2>
          {proposal ? <ProposalBadge /> : null}
        </div>
        {lead ? <p className="max-w-lead text-16 text-muted">{lead}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Example({ label, use, children }: { label: string; use?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
      <div>
        <h3 className="text-14 font-bold">{label}</h3>
        {use ? <p className="text-13 text-muted">{use}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

function SwatchList({ swatches }: { swatches: readonly Swatch[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {swatches.map((item) => (
        <li key={item.token} className="flex items-start gap-3 rounded-card border border-line bg-surface p-3">
          <span
            aria-hidden="true"
            className={cx("size-14 shrink-0 rounded-control border", isLight(item.hex) ? "border-line-strong" : "border-transparent")}
            style={{ backgroundColor: item.hex }}
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-14 font-bold">{t(item.name)}</p>
            <p className="text-13 font-semibold tracking-[0.04em]">{item.hex}</p>
            <p className="text-13 text-muted">{t(item.use)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function LookScreen({ page = 1 }: { page?: number }) {
  const current = Math.min(Math.max(1, page), PAGING_TOTAL);
  return (
    <Container className="flex flex-col gap-8 pb-16">
      <PageHeader title={t("nav.pages.look")} lead={t("look.lead")}>
        <p className="max-w-lead text-14 text-muted">{t("look.howTo")}</p>
      </PageHeader>

      <nav aria-label={t("look.contents")} className="rounded-panel bg-tint p-4">
        <p className="pb-2 text-13 font-bold text-muted">{t("look.contents")}</p>
        <ul className="flex flex-wrap gap-2">
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <Chip href={`#${section.id}`}>{t(section.title)}</Chip>
            </li>
          ))}
        </ul>
      </nav>

      <Section id="cvetove" title="look.sections.colors" lead={t("look.colorsLead")}>
        <SwatchList swatches={BRAND_COLORS} />
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-18 font-bold">{t("look.controlsTitle")}</h3>
          <ProposalBadge />
        </div>
        <p className="max-w-lead text-14 text-muted">{t("look.controlsLead")}</p>
        <SwatchList swatches={CONTROL_COLORS} />
      </Section>

      <Section id="temi" title="look.sections.themes" lead={t("look.themes.lead")} proposal>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {THEME_KEYS.map((key) => (
            // data-theme оцветява само мострата: без data-theme-area страницата не се променя.
            <li key={key} data-theme={key} className="flex flex-col items-start gap-3 rounded-panel border border-line bg-page p-5">
              <div className="flex flex-col gap-1">
                <h3 className="text-18 font-bold">{t(`look.themes.roles.${key}.name`)}</h3>
                <p className="text-13 text-muted">{t(`look.themes.roles.${key}.who`)}</p>
              </div>
              <p className="font-display text-21 font-bold text-main">{t("look.themes.sample.heading")}</p>
              <a href="#temi" className="inline-flex min-h-11 items-center font-bold underline">
                {t("look.themes.sample.link")}
              </a>
              <span className={cx(MENU_ITEM_CLASSES, MENU_ITEM_ACTIVE_CLASSES, "w-full")}>{t("look.themes.sample.menuItem")}</span>
              <Chip selected>{t("look.chips.selected")}</Chip>
              <div className="flex flex-wrap gap-2">
                <Button variant="quiet">{t("look.themes.sample.outline")}</Button>
                <Button>{t("look.themes.sample.gold")}</Button>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="sastoyaniya" title="look.sections.states" lead={t("look.statesLead")} proposal>
        <SwatchList swatches={STATE_COLORS} />
      </Section>

      <Section id="bukvi" title="look.sections.type" lead={t("look.typeLead")}>
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="text-18 font-bold">{t("look.fonts.manrope.name")}</h3>
            <p className="text-14 text-muted">{t("look.fonts.manrope.use")}</p>
            <p className="text-18">{t("look.sampleText")}</p>
            <p className="text-13 font-bold text-muted">{t("look.weights")}</p>
            <ul className="flex flex-col gap-1 text-16">
              <li className="font-normal">400 — {t("look.sampleHeading")}</li>
              <li className="font-medium">500 — {t("look.sampleHeading")}</li>
              <li className="font-semibold">600 — {t("look.sampleHeading")}</li>
              <li className="font-bold">700 — {t("look.sampleHeading")}</li>
              <li className="font-extrabold">800 — {t("look.sampleHeading")}</li>
            </ul>
          </Card>
          <Card>
            <h3 className="text-18 font-bold">{t("look.fonts.philosopher.name")}</h3>
            <p className="text-14 text-muted">{t("look.fonts.philosopher.use")}</p>
            <p className="font-display text-34 font-bold">{t("look.sampleHeading")}</p>
            <p className="font-display text-26 font-normal">{t("look.sampleHeading")}</p>
            <p className="font-display text-26 font-bold italic">{t("look.sampleHeading")}</p>
          </Card>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-18 font-bold">{t("look.scaleTitle")}</h3>
          <ProposalBadge />
        </div>
        <p className="text-14 text-muted">{t("look.scaleLead")}</p>
        <ul className="flex flex-col gap-3">
          {TYPE_SCALE.map((item) => (
            <li key={item.className} className="flex flex-col gap-1 border-b border-line pb-3">
              <span className="text-13 text-muted">
                <span className="font-bold text-ink">{item.size}</span> — {t(item.use)}
              </span>
              <span className={cx(item.className, item.className === "text-hero" || item.className === "text-34" ? "font-display font-bold" : "")}>
                {t("look.sampleHeading")}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="forma" title="look.sections.shapes" lead={t("look.shapesLead")}>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {RADII.map((item) => (
            <li key={item.className} className="flex flex-col gap-2">
              <span aria-hidden="true" className={cx("h-16 border-2 border-main bg-tint", item.className)} />
              <span className="text-13">
                <span className="font-bold">{item.size}</span> — {t(item.use)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2">
          <span aria-hidden="true" className="h-20 max-w-md rounded-tile bg-surface shadow-float" />
          <span className="text-13">{t("look.shadow")}</span>
        </div>
      </Section>

      <Section id="butoni" title="look.sections.buttons" lead={t("look.buttonsLead")}>
        <div className="grid gap-4 md:grid-cols-2">
          <Example label={t("look.buttons.primary")} use={t("look.buttons.primaryUse")}>
            <Button>{t("common.send")}</Button>
            <Button size="lg">{t("look.buttons.large")}</Button>
            <Button loading>{t("look.buttons.loading")}</Button>
            <Button disabled>{t("look.buttons.disabled")}</Button>
          </Example>
          <Example label={t("look.buttons.quiet")} use={t("look.buttons.quietUse")}>
            <Button variant="quiet">{t("common.cancel")}</Button>
            <Button variant="quiet" size="lg">{t("look.buttons.large")}</Button>
            <Button variant="quiet" loading>{t("look.buttons.loading")}</Button>
            <Button variant="quiet" disabled>{t("look.buttons.disabled")}</Button>
          </Example>
          <Example label={t("look.buttons.danger")} use={t("look.buttons.dangerUse")}>
            <Button variant="danger">{t("profile.signOut.everywhere")}</Button>
            <Button variant="danger" loading>{t("look.buttons.loading")}</Button>
            <Button variant="danger" disabled>{t("look.buttons.disabled")}</Button>
          </Example>
          <Example label={t("look.buttons.link")} use={t("look.buttons.linkUse")}>
            <Button variant="link">{t("common.more")}</Button>
            <Button variant="link" disabled>{t("look.buttons.disabled")}</Button>
          </Example>
          <Example label={t("look.buttons.asLink")} use={t("look.buttons.asLinkUse")}>
            <ButtonLink href={routes.search}>{t("nav.search")}</ButtonLink>
            <ButtonLink href={routes.forFirms} variant="quiet">
              {t("nav.forFirms")}
            </ButtonLink>
          </Example>
        </div>
      </Section>

      <Section id="poleta" title="look.sections.fields" lead={t("look.fieldsLead")} proposal>
        <div className="grid gap-4 rounded-panel border border-line bg-surface p-5 md:grid-cols-2">
          <Field label={t("look.fields.normal")}>
            <Input name="look-name" autoComplete="off" />
          </Field>
          <Field label={t("look.fields.hint")} hint={t("look.fields.hintText")}>
            <Input name="look-phone" type="tel" autoComplete="off" />
          </Field>
          <Field label={t("look.fields.error")} error={t("look.fields.errorText")}>
            <Input name="look-email" type="email" autoComplete="off" defaultValue="ime@" />
          </Field>
          <Field label={t("look.fields.required")} required>
            <Input name="look-title" autoComplete="off" />
          </Field>
          <Field label={t("look.fields.password")}>
            <PasswordInput name="look-password" autoComplete="off" />
          </Field>
          <Field label={t("look.fields.select")}>
            <Select
              name="look-city"
              placeholder={t("common.chooseOption")}
              options={[
                { value: "a", label: t("look.fields.selectOptionA") },
                { value: "b", label: t("look.fields.selectOptionB") },
              ]}
            />
          </Field>
          <Field label={t("look.fields.textarea")} className="md:col-span-2">
            <Textarea name="look-note" rows={3} />
          </Field>
          <Field label={t("look.fields.disabled")}>
            <Input name="look-disabled" disabled defaultValue={t("look.fields.selectOptionA")} />
          </Field>
          <div className="flex flex-col gap-1">
            <Checkbox name="look-terms" label={t("look.fields.checkbox")} />
            <Checkbox name="look-terms-error" label={t("look.fields.checkbox")} error={t("look.fields.checkboxError")} />
          </div>
          <RadioCards
            name="look-kind"
            legend={t("look.fields.radioLegend")}
            defaultValue="personal"
            className="md:col-span-2"
            options={[
              { value: "personal", label: t("look.fields.radioA"), description: t("look.fields.radioADesc") },
              { value: "business", label: t("look.fields.radioB"), description: t("look.fields.radioBDesc") },
            ]}
          />
          <RadioCards
            name="look-plan"
            legend={t("look.fields.segmentedLegend")}
            variant="segmented"
            defaultValue="free"
            options={[
              { value: "free", label: t("look.fields.segmentedA") },
              { value: "paid", label: t("look.fields.segmentedB") },
            ]}
          />
        </div>
      </Section>

      <Section id="karti" title="look.sections.cards" lead={t("look.cardsLead")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <h3 className="text-18 font-bold">{t("look.cards.default")}</h3>
            <p className="text-14 text-muted">{t("look.cards.defaultUse")}</p>
          </Card>
          <Card tone="paid">
            <h3 className="text-18 font-bold">{t("look.cards.paid")}</h3>
            <p className="text-14 text-muted">{t("look.cards.paidUse")}</p>
            <div>
              <Badge tone="gold">{t("plan.ad")}</Badge>
            </div>
          </Card>
          <Card tone="tint">
            <h3 className="text-18 font-bold">{t("look.cards.tint")}</h3>
            <p className="text-14 text-muted">{t("look.cards.tintUse")}</p>
          </Card>
        </div>
      </Section>

      <Section id="chipove" title="look.sections.chips" lead={t("look.chipsLead")}>
        <div className="flex flex-wrap gap-2">
          <Chip>{t("look.chips.normal")}</Chip>
          <Chip selected>{t("look.chips.selected")}</Chip>
        </div>
        <h3 className="text-16 font-bold">{t("look.chips.kinds")}</h3>
        <ul className="flex flex-wrap gap-2">
          {openCategories().map((category) => (
            <li key={category.key}>
              <KindChip kind={category.key} />
            </li>
          ))}
        </ul>
        <h3 className="text-16 font-bold">{t("look.chips.badges")}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="gold">{t("look.chips.badgeGold")}</Badge>
          <Badge tone="outline">{t("look.chips.badgeOutline")}</Badge>
          <Badge tone="tint">{t("look.chips.badgeTint")}</Badge>
          <Badge tone="tint" shape="box">
            {t("look.chips.badgeTint")}
          </Badge>
          <Badge tone="success">{t("look.chips.badgeSuccess")}</Badge>
          <Badge tone="warning">{t("look.chips.badgeWarning")}</Badge>
          <Badge tone="error">{t("look.chips.badgeError")}</Badge>
        </div>
        <h3 className="text-16 font-bold">{t("look.chips.demo")}</h3>
        <div className="flex flex-col items-start gap-2">
          <DemoMark />
          <DemoNotice />
        </div>
      </Section>

      <Section id="plan" title="look.sections.plan" lead={t("look.planLead")}>
        <div className="grid gap-4 md:grid-cols-3">
          <Example label={t("plan.free")} use={t("look.planUse.free")}>
            <PlanMark kind="free" />
          </Example>
          <Example label={t("plan.paid")} use={t("look.planUse.paid")}>
            <PlanMark kind="paid" />
          </Example>
          <Example label={t("plan.locked")} use={t("look.planUse.locked")}>
            <PlanMark kind="locked" className="w-full" />
          </Example>
        </div>
        <PlanMark
          kind="locked"
          action={
            <ButtonLink href={routes.forFirms} variant="primary">
              {t("look.planUse.lockedAction")}
            </ButtonLink>
          }
        />
        <p className="text-14">{t("plan.oneFee")}</p>
      </Section>

      <Section id="belezhki" title="look.sections.notices" lead={t("look.noticesLead")} proposal>
        <div className="grid gap-3">
          <Notice tone="info" title={t("look.notices.info")}>
            {t("look.notices.infoText")}
          </Notice>
          <Notice tone="success" title={t("look.notices.success")}>
            {t("look.notices.successText")}
          </Notice>
          <Notice
            tone="warning"
            title={t("look.notices.warning")}
            action={
              <ButtonLink href={routes.signIn} variant="quiet">
                {t("look.notices.action")}
              </ButtonLink>
            }
          >
            {t("look.notices.warningText")}
          </Notice>
          <Notice tone="error" title={t("look.notices.error")}>
            {t("look.notices.errorText")}
          </Notice>
        </div>
      </Section>

      <Section id="prazno" title="look.sections.statesUi" lead={t("look.statesUiLead")} proposal>
        <div className="grid gap-4 md:grid-cols-2">
          <Example label={t("look.statesUi.empty")}>
            <EmptyState className="w-full">{t("look.statesUi.emptyText")}</EmptyState>
          </Example>
          <Example label={t("look.statesUi.error")}>
            <ErrorState className="w-full" retryHref={routes.look}>
              {t("states.serverWaking")}
            </ErrorState>
          </Example>
          <Example label={t("look.statesUi.loading")} use={t("look.statesUi.spinner")}>
            <div className="flex w-full flex-col gap-3">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton lines={3} />
              <span className="inline-flex items-center gap-2 text-14 text-muted">
                <Spinner />
                {t("states.loading")}
              </span>
            </div>
          </Example>
          <Example label={t("look.statesUi.coming")}>
            <ComingSoon module="MG" title={t("look.statesUi.comingTitle")} className="w-full" />
          </Example>
        </div>
      </Section>

      <Section id="stranici" title="look.sections.paging" lead={t("look.pagingLead")} proposal>
        <Pagination
          page={current}
          totalPages={PAGING_TOTAL}
          hrefFor={(p) => `${routes.look}?strana=${p}#stranici`}
        />
      </Section>

      <Section id="fokus" title="look.sections.focus" lead={t("look.focusLead")} proposal>
        <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5">
          <p className="text-14 font-bold">{t("look.focus.frame")}</p>
          <span className="inline-flex min-h-11 w-fit items-center rounded-control border border-main px-[18px] text-14 font-bold text-main outline-3 outline-offset-2 outline-main">
            {t("look.focus.sample")}
          </span>
        </div>
        <p className="text-14 text-muted">{t("look.focus.tryIt")}</p>
      </Section>

      <Section id="logo" title="look.sections.logo" lead={t("look.logoLead")}>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5">
            <p className="text-13 font-bold text-muted">{t("look.logo.white")}</p>
            <Logo href={null} />
          </div>
          <div className="flex flex-col gap-3 rounded-panel border border-line bg-tint p-5">
            <p className="text-13 font-bold text-muted">{t("look.logo.tint")}</p>
            <Logo href={null} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-14 text-muted">{t("look.logo.tagline", { tagline: t("brand.tagline") })}</p>
          <ProposalBadge />
        </div>
      </Section>

      <Section id="moduli" title="look.sections.modules" lead={t("look.modulesLead")}>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-14 text-muted">{t("look.modules.siteNamesNote")}</p>
          <ProposalBadge />
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {MODULE_CODES.map((code) => {
            const info = MODULES[code];
            const siteName = moduleName(code);
            return (
              <li key={code} className="flex flex-col gap-3 rounded-tile border border-line bg-surface p-5">
                <ModuleSign code={code} size="lg" showCode />
                <p className="text-13 font-bold text-muted">
                  {t("look.modules.color")} {moduleColorName(code)} · {info.color}
                </p>
                <p className="font-display text-21 font-bold">{siteName ?? moduleInternalName(code)}</p>
                <dl className="flex flex-col gap-1 text-13">
                  <div>
                    <dt className="inline font-bold">{t("look.modules.siteName")}</dt>{" "}
                    <dd className="inline">{siteName ?? t("look.modules.noSiteName")}</dd>
                  </div>
                  <div>
                    <dt className="inline font-bold">{t("look.modules.internal")}</dt>{" "}
                    <dd className="inline text-muted-strong">{moduleInternalName(code)}</dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
        <p className="text-14 text-muted">{t("look.modules.whiteNote")}</p>
        <Example label={t("look.modules.sizes")} use={t("look.modules.sizesUse")}>
          <ModuleSign code="RES" size="xs" />
          <ModuleSign code="RES" size="sm" />
          <ModuleSign code="RES" size="md" />
          <ModuleSign code="RES" size="lg" />
          <ModuleSign code="CER" size="md" />
        </Example>
      </Section>

      <Section id="shirini" title="look.sections.layout" lead={t("look.layoutLead")} proposal>
        <ul className="grid gap-2 sm:grid-cols-2">
          {(
            [
              "look.layout.phone",
              "look.layout.breakpoints",
              "look.layout.content",
              "look.layout.tables",
              "look.layout.touch",
              "look.layout.photos",
            ] as const
          ).map((key) => (
            <li key={key} className="rounded-control bg-tint px-4 py-3 text-14">
              {t(key)}
            </li>
          ))}
        </ul>
      </Section>
    </Container>
  );
}
