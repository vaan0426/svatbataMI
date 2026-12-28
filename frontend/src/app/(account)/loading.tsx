import { Container, PageSkeleton } from "@/ui";

/** „Зарежда се“ на страниците след вход — под горната лента. */
export default function Loading() {
  return (
    <Container>
      <PageSkeleton />
    </Container>
  );
}
