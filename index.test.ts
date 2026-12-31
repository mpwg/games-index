// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { render } from "./render.mjs";

const template = await Bun.file(new URL("./index.html", import.meta.url)).text();
const games = [
  {
    slug: "busbande",
    title: "Busbande",
    de: "Hol alle Fahrgäste ab.",
    en: "Free the buses.",
    icon: "/busbande/v1/icon512.png",
    theme: "bus",
  },
  {
    slug: "mauzdoku",
    title: "MauzDoku",
    de: "Finde die Katzen.",
    en: "Find the cats.",
    icon: "/mauzdoku/icon.svg",
    theme: "cat",
  },
  {
    slug: "orchard",
    title: "Obstgartenmeisterschaft",
    de: "Ernte Obst.",
    en: "Pick fruit.",
    icon: "/orchard/apple.png",
  },
  {
    slug: "river",
    title: "River",
    de: "Paddle.",
    en: "Row.",
    icon: "/river/icon.png",
    theme: "new",
  },
  {
    slug: "stars",
    title: "Stars",
    de: "Zähle Sterne.",
    en: "Count stars.",
    icon: "/stars/icon.svg",
  },
];

for (const [count, rows] of [
  [1, 1],
  [2, 1],
  [5, 3],
]) {
  test(`show all ${count} games in order on ${rows} shelves`, () => {
    const selection = games.slice(0, count);
    const links: string[] = [];
    const icons: string[] = [];
    let shelves = 0;
    let scripts = 0;
    new HTMLRewriter()
      .on("main .shelf", {
        element() {
          shelves++;
        },
      })
      .on("main a", {
        element(a) {
          links.push(a.getAttribute("href") ?? "");
        },
      })
      .on("main img", {
        element(img) {
          icons.push(img.getAttribute("src") ?? "");
        },
      })
      .on("script,link[rel=stylesheet]", {
        element() {
          scripts++;
        },
      })
      .transform(render(template, "en", selection));
    expect(links).toEqual(
      ["/busbande/", "/mauzdoku/", "/orchard/", "/river/", "/stars/"].slice(0, count),
    );
    expect(icons).toEqual(selection.map((game) => game.icon));
    expect(shelves).toBe(rows);
    expect(scripts).toBe(0);
  });
}

test("language selection translates the shelf, play links and empty state", () => {
  for (const [locale, title, action, summary, empty] of [
    ["de", "Spieleschrank", "Spielen", "Finde die Katzen.", "Noch keine Spiele"],
    ["en", "Game shelf", "Play", "Find the cats.", "No games yet"],
  ]) {
    const html = render(template, locale, games.slice(0, 2));
    expect(html).toContain(`lang="${locale}"`);
    expect(html).toContain(`href="/?lang=${locale}"`);
    const selected: string[] = [];
    new HTMLRewriter()
      .on('nav a[aria-current="page"]', {
        element(link) {
          selected.push(link.getAttribute("hreflang") ?? "");
        },
      })
      .transform(html);
    expect(selected).toEqual([locale]);
    expect(html).toContain(title);
    expect(html).toContain(summary);
    expect(html).toContain(action);
    expect(html).not.toContain("{{");
    const blank = render(template, locale, []);
    expect(blank).toContain(empty);
    expect(blank).not.toContain("/busbande/");
    expect(blank).not.toContain("/mauzdoku/");
  }
});

test("catalog text and attributes cannot inject markup or replace template variables", () => {
  const game = {
    slug: "mint",
    title: "R&B <i>hello</i> $& {{LANG}}",
    de: "<script>bad()</script>",
    en: '"><script>bad()</script>',
    icon: '/mint/a.png" onload="bad()',
    theme: 'cat" onclick="bad()',
  };
  for (const locale of ["de", "en"]) {
    const html = render(template, locale, [game]);
    expect(html).toContain("R&amp;B &lt;i&gt;hello&lt;/i&gt; $&amp; {{LANG}}");
    expect(html).toContain("&lt;script&gt;bad()&lt;/script&gt;");
    let elements = 0;
    new HTMLRewriter()
      .on("script, i, [onclick], [onload]", {
        element() {
          elements++;
        },
      })
      .transform(html);
    expect(elements).toBe(0);
  }
});
