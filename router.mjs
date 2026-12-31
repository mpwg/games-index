// SPDX-License-Identifier: AGPL-3.0-or-later
import { render } from "./render.mjs";
import { isSlug } from "./scripts/catalog.mjs";

function chooseLanguage(override, header) {
  if (override === "de" || override === "en") return override;
  let best = "en";
  let weight = 0;
  for (const range of header.toLowerCase().split(",")) {
    const [tag, q = "1"] = range.trim().split(/\s*;\s*q\s*=\s*/);
    const language = tag.split("-")[0];
    const priority = Number(q);
    if ((language === "de" || language === "en") && priority > weight && priority <= 1) {
      best = language;
      weight = priority;
    }
  }
  return best;
}

export async function respond(request, template, catalog, origin = fetch) {
  const url = new URL(request.url);
  const shelf = url.pathname === "/" || url.pathname === "/index.html";
  const slug = url.pathname.slice(1);
  if (!shelf && !isSlug(slug)) return origin(request);
  if (request.method !== "GET" && request.method !== "HEAD") {
    if (!shelf) return origin(request);
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  let games;
  try {
    games = await catalog();
  } catch {
    if (!shelf) return origin(request);
    return new Response(null, {
      status: 503,
      headers: { "Retry-After": "60", "Cache-Control": "no-store" },
    });
  }
  if (!shelf) {
    if (!games.some(game => game.slug === slug)) return origin(request);
    url.pathname += "/";
    return Response.redirect(url.href, 307);
  }
  const lang = chooseLanguage(url.searchParams.get("lang"), request.headers.get("Accept-Language") ?? "");
  return new Response(request.method === "HEAD" ? null : render(template, lang, games), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": lang,
      "Cache-Control": "private, no-cache, no-transform",
      "Vary": "Accept-Language",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
      "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'none'",
    },
  });
}
