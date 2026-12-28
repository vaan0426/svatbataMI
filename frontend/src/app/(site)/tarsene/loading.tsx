import { Container, PageSkeleton } from "@/ui";

/**
 * „Зарежда се“ само на търсенето — то чака сървъра за градовете и фирмите.
 * Нарочно не е за цялата група (site): там <Suspense> над страницата би започнал отговора
 * с 200 преди notFound() или redirect() — тогава непозната фирма нямаше да дава 404,
 * а влязъл човек на /vhod нямаше да получи истинско пренасочване (виж loading.md, „Status codes“).
 */
export default function Loading() {
  return (
    <Container>
      <PageSkeleton />
    </Container>
  );
}
