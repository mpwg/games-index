// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";

const page = Bun.file(new URL("./index.html", import.meta.url));

test("the shelf opens both games with local icons and needs no scripts", async () => {
  expect(await page.exists()).toBe(true);
  const links: string[] = [];
  const icons: string[] = [];
  const scripts: string[] = [];
  new HTMLRewriter()
    .on("main a", {
      element: (a) => {
        links.push(a.getAttribute("href") ?? "");
      },
    })
    .on("main img", {
      element: (img) => {
        icons.push(img.getAttribute("src") ?? "");
      },
    })
    .on("script,link[rel=stylesheet]", {
      element: (el) => {
        scripts.push(el.tagName);
      },
    })
    .transform(await page.text());
  expect(links).toEqual(["/busbande/", "/mauzdoku/"]);
  expect(icons).toHaveLength(2);
  expect(icons[0]).toMatch(/^\/busbande\/.+\.png$/);
  expect(icons[1]).toMatch(/^\/mauzdoku\/.+\.svg$/);
  expect(scripts).toEqual([]);
});

test("each language has a heading, descriptions and play links", async () => {
  expect(await page.exists()).toBe(true);
  const template = await page.text();
  for (const [locale, title, action] of [
    ["de", "Spieleschrank", "Spielen"],
    ["en", "Game shelf", "Play"],
  ]) {
    const html = template.replace("{{LANG}}", locale);
    const labels: string[] = [];
    let root = "";
    let languageLink = "";
    new HTMLRewriter()
      .on("html", {
        element: (el) => {
          root = el.getAttribute("lang") ?? "";
        },
      })
      .on(`nav a[hreflang="${locale}"]`, {
        element: (a) => {
          languageLink = a.getAttribute("href") ?? "";
        },
      })
      .on(`main [lang="${locale}"]`, {
        text: (part) => {
          if (part.text.trim()) labels.push(part.text.trim());
        },
      })
      .transform(html);
    expect(root).toBe(locale);
    expect(html).not.toContain("{{LANG}}");
    expect(languageLink).toBe(`/?lang=${locale}`);
    expect(labels).toEqual([
      title,
      locale === "de" ? expect.stringContaining("Fahrgäste") : expect.stringContaining("bus"),
      action,
      locale === "de" ? expect.stringContaining("Katzen") : expect.stringContaining("cats"),
      action,
    ]);
  }
});
