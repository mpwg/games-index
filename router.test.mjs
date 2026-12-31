// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { respond } from "./router.mjs";

const games = ["busbande", "mauzdoku", "new-3"].map(slug => ({
  slug, title: slug, icon: "/" + slug + "/logo.png", de: "Hallo", en: "Hello",
}));

function visit(path, language = "de-AT", method = "GET", catalog = async () => games) {
  const request = new Request("https://games.gehri.xyz" + path, {
    method,
    headers: { "Accept-Language": language },
  });
  return respond(request, '<html lang="{{LANG}}">{{SHELVES}}</html>', catalog,
    (req) => new Response(req.url, { status: 404 }));
}

test("the shelf negotiates languages without caching another visitor's language", async () => {
  for (const [path, header, language] of [
    ["/", "de-AT", "de"],
    ["/index.html", "de;q=0.25, en-GB", "en"],
    ["/", "fr-FR, de-CH;q=0.8, en;q=0.5", "de"],
    ["/", "es, it", "en"],
    ["/", "de;q=0", "en"],
    ["/?lang=de", "en-GB", "de"],
    ["/?lang=en", "de-DE", "en"],
    ["/?lang=it", "de-DE", "de"],
  ]) {
    const response = await visit(path, header);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-language")).toBe(language);
    expect(response.headers.get("vary")).toContain("Accept-Language");
    expect(await response.text()).toContain('lang="' + language + '"');
  }
  expect(await (await visit("/", "en", "HEAD")).text()).toBe("");
  expect((await visit("/", "de", "POST")).status).toBe(405);
});

test("exact game paths normalize the trailing slash and preserve queries", async () => {
  for (const { slug: game } of games) {
    const response = await visit("/" + game + "?id=8%2B9&level=3");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://games.gehri.xyz/" + game + "/?id=8%2B9&level=3"
    );
  }
});

test("leave game assets and unmatched paths to the existing origin", async () => {
  for (const path of ["/mauzdoku2/", "/busbande/sw.js", "/busbande/?test", "/elsewhere"]) {
    const response = await visit(path);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("https://games.gehri.xyz" + path);
  }
});

test("the shelf and exact redirects use the same live catalog", async () => {
  const page = await visit("/");
  expect(await page.text()).toContain('href="/new-3/"');
  const removed = await visit("/busbande", "de", "GET", async () => []);
  expect(removed.status).toBe(404);
});

test("do not read KV for assets, paths owned by games or unsupported methods", async () => {
  let calls = 0;
  async function catalog() { calls++; return []; }
  for (const path of ["/sw.js", "/other/one", "/other/", "/favicon.ico"]) {
    expect((await visit(path, "en", "GET", catalog)).status).toBe(404);
  }
  expect((await visit("/", "en", "POST", catalog)).status).toBe(405);
  expect(calls).toBe(0);
});

test("if no catalog is available, signal a temporary failure and preserve origin fallback", async () => {
  async function unavailable() { throw new Error("KV unavailable"); }
  const page = await visit("/", "en", "GET", unavailable);
  expect(page.status).toBe(503);
  expect(page.headers.get("retry-after")).toBe("60");
  expect((await visit("/unknown", "en", "GET", unavailable)).status).toBe(404);
});
