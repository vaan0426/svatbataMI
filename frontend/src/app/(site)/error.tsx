"use client";

import { Container, ErrorState } from "@/ui";

/** Грешка в публична страница: спокоен текст и „Опитайте пак“ (сървърът може да се събужда). */
export default function SiteError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Container className="py-8">
      <ErrorState titleAs="h1" onRetry={() => retry()} />
    </Container>
  );
}
