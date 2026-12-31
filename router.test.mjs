// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { respond } from "./router.mjs";

function visit(path, language = "de-AT", method = "GET") {
  const request = new Request("https://games.gehri.xyz" + path, {
    method,
    headers: { "Accept-Language": language },
  });
  return respond(request, '<html lang="{{LANG}}"></html>',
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
  for (const game of ["busbande", "mauzdoku"]) {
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
