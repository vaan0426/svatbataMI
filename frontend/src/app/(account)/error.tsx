"use client";

import { Container, ErrorState } from "@/ui";

/** Грешка след вход (например сървърът не отговаря): спокоен текст и „Опитайте пак“. */
export default function AccountError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Container className="py-8">
      <ErrorState titleAs="h1" onRetry={() => retry()} />
    </Container>
  );
}
