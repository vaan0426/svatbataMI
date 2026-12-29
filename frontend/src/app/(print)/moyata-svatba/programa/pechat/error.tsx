"use client";

import { Container, ErrorState } from "@/ui";

/** Листът е извън рамката след вход, затова има своя „Опитайте пак“, когато сървърът не отговаря. */
export default function PrintError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Container as="main" className="py-8">
      <ErrorState titleAs="h1" onRetry={() => retry()} />
    </Container>
  );
}
