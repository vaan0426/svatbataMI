import { notFound } from "next/navigation";

import { errorMessage } from "@/i18n/errors";
import type { ApiFailure } from "@/lib/api/core";
import { ErrorState } from "@/ui";

import { ScreenHead } from "./parts";

// Когато четенето на екрана не успее: фирма, която вече я няма, е „Няма такава страница“;
// всичко друго — заглавието и „Опитайте пак“.

export function LoadFailed({
  failure,
  title,
  eyebrow,
  retryHref,
}: {
  failure: ApiFailure;
  title: string;
  eyebrow: string;
  retryHref: string;
}) {
  if (failure.status === 404) notFound();
  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={eyebrow} title={title} />
      <ErrorState retryHref={retryHref}>{errorMessage(failure)}</ErrorState>
    </div>
  );
}
