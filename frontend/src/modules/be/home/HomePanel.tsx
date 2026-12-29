import { VENUE_KIND } from "../search/filters";
import { loadSearchLists } from "../search/lists";

import { SetupPanel } from "./SetupPanel";

// Какво стои горе на началната страница на мястото на картата „Започнете със своята сватба“.
// Тук е единственото решение кое състояние се вижда; формата е в SetupPanel. Днес всички
// виждат формата: тя не пита кой гледа и нищо не записва. Стои в свой <Suspense>.

export async function HomePanel() {
  const { cities, kinds } = await loadSearchLists();
  return <SetupPanel cities={cities} withVenues={kinds.some((kind) => kind.key === VENUE_KIND)} />;
}
