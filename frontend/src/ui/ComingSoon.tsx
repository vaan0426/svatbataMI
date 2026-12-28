import type { ReactNode } from "react";

import { t } from "@/i18n";
import { moduleName, type ModuleCode } from "@/lib/modules";

import { Badge } from "./Badge";
import { cx } from "./cx";
import { IconPad } from "./Icon";
import type { SignName } from "./signDrawings";

// „Предстои“: частта още я няма (няма адрес на сървъра за нея). Показва меката
// икона на това, което предстои, името на частта и кратко изречение. Никога бутон, който не прави нищо.

/** Малкото „(предстои)“ до нещо в списък, което още не е готово. */
export function ComingHint({ className }: { className?: string }) {
  return <span className={cx("text-13", className)}>({t("states.comingHint")})</span>;
}

export function ComingSoon({
  module,
  sign,
  title,
  children,
  headingLevel = 2,
  className,
}: {
  /** Модулът, на който е частта. */
  module: ModuleCode;
  /** Иконата — за какво е частта (гости, запитване, страница …), не на кой модул е. */
  sign: SignName;
  /** Какво предстои, например „Запитвания и оферти“; иначе — името на модула. */
  title?: ReactNode;
  /** Пояснение; иначе — общото „Тази част се подготвя…“. */
  children?: ReactNode;
  /** Нивото на заглавието: 3, когато стои вътре в раздел с h2. */
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const name = moduleName(module);
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section
      className={cx("flex flex-wrap items-start gap-4 rounded-panel border border-dashed border-line-strong bg-lilac p-5", className)}
    >
      <IconPad name={sign} size="md" />
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="outline">{t("states.coming")}</Badge>
          {name && title ? <span className="text-13 text-muted">{name}</span> : null}
        </div>
        <Heading className="font-sans text-18 font-bold">{title ?? name ?? t("states.coming")}</Heading>
        <div className="text-14 text-muted">{children ?? t("states.comingText")}</div>
      </div>
    </section>
  );
}
