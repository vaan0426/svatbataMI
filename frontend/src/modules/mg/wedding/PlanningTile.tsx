import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { ModuleCode } from "@/lib/modules";
import { Badge, Card, ModuleSign, PlanMark } from "@/ui";

import type { Allowance } from "./plan";

// Една част от подготовката (гости, покани, настаняване …): знакът на модула,
// заглавие, какво ще правите там, дали екранът вече работи и какво позволява планът.

export interface PlanningTileProps {
  code: ModuleCode;
  title: string;
  text: string;
  /** true — екранът работи; иначе е „Предстои“. */
  ready?: boolean;
  /** Безплатна част (показва „Безплатно“). */
  free?: boolean;
  /** Какво позволява планът (от сървъра); null — нищо не е казано. */
  allowance?: Allowance | null;
  /** Пред текста на плана, например „Детайлна сметка:“. */
  allowanceLabel?: string;
  /** Човекът няма право да вижда тази част в сватбата. */
  noAccess?: boolean;
  /** Истинско действие (връзка) — никога бутон, който не прави нищо. */
  action?: ReactNode;
}

function AllowanceLine({ allowance, label }: { allowance: Allowance; label?: string }) {
  if (allowance.kind === "off") {
    return <PlanMark kind="locked" label={label ? `${label} ${t("plan.locked")}` : t("plan.locked")} />;
  }
  return (
    <p className="text-14">
      <span className="font-bold">{label ?? t("wedding.parts.planLabel")}</span> {allowance.text}
      {allowance.usage ? <span className="block text-13 text-muted">{allowance.usage}</span> : null}
    </p>
  );
}

export function PlanningTile({
  code,
  title,
  text,
  ready = false,
  free = false,
  allowance,
  allowanceLabel,
  noAccess = false,
  action,
}: PlanningTileProps) {
  return (
    <Card as="article" padding="sm" className="h-full">
      <div className="flex items-start gap-3">
        <ModuleSign code={code} size="sm" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 className="text-18 font-bold">{title}</h3>
          <div className="flex flex-wrap gap-2">
            {ready ? (
              <Badge tone="success">{t("wedding.parts.search.ready")}</Badge>
            ) : (
              <Badge tone="outline">{t("states.coming")}</Badge>
            )}
            {free ? <PlanMark kind="free" /> : null}
          </div>
        </div>
      </div>
      <p className="text-14 text-muted">{text}</p>
      {noAccess ? (
        <p className="text-14 font-semibold text-muted">{t("wedding.parts.noAccess")}</p>
      ) : allowance ? (
        <AllowanceLine allowance={allowance} label={allowanceLabel} />
      ) : null}
      {action ? <div className="mt-auto pt-1">{action}</div> : null}
    </Card>
  );
}
