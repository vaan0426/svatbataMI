// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server.edge";
import { describe, expect, it } from "vitest";

import Loading from "./loading";

describe("„зарежда се“ на търсенето", () => {
  const html = renderToStaticMarkup(<Loading />);

  it("без JavaScript казва с думи, че търсенето го иска, а сивите блокове се скриват", () => {
    expect(html).toMatch(
      /<noscript><p[^>]*>Търсенето и списъкът с фирмите се показват само с включен JavaScript в браузъра\.<\/p><\/noscript>/,
    );
    expect(html).toMatch(/<div class="noscript:hidden"><div role="status"/);
  });

  it("знакът, по който завесата чака страницата, остава", () => {
    expect(html).toContain("data-page-skeleton");
  });
});
