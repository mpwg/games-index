// SPDX-License-Identifier: AGPL-3.0-or-later
import { realpath } from "node:fs/promises";
import { join, sep } from "node:path";

const imageTypes = {
  svg: ["image/svg+xml"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  webp: ["image/webp"],
  avif: ["image/avif"],
  ico: ["image/x-icon", "image/vnd.microsoft.icon"],
};

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function readPage(bytes) {
  const page = {};
  new HTMLRewriter()
    .on("html[lang]", {
      element(el) {
        page.lang ??= el.getAttribute("lang");
      },
    })
    .on("base[href]", {
      element(el) {
        page.base ??= el.getAttribute("href");
      },
    })
    .on("link[href][rel]", {
      element(el) {
        if (el.getAttribute("rel").toLowerCase().split(/\s+/).includes("manifest")) {
          page.manifest ??= el.getAttribute("href");
        }
      },
    })
    .transform(new TextDecoder().decode(bytes));
  if (!page.manifest) throw new Error("Missing manifest link");
  return page;
}

function preferredIcon(icons, resolve) {
  const candidates = [];
  for (const icon of Array.isArray(icons) ? icons : []) {
    if (!text(icon?.src)) continue;
    const purpose = (text(icon.purpose) || "any").split(/\s+/);
    const general = purpose.includes("any");
    if (!general && !purpose.includes("maskable")) continue;
    let url;
    try {
      url = resolve(icon.src);
    } catch {
      continue;
    }
    const ext = url.pathname.match(/\.(svg|png|jpg|webp|avif|ico)$/)?.[1];
    if (!ext || (icon.type && !imageTypes[ext].includes(icon.type))) continue;
    const sizes = text(icon.sizes)
      .split(/\s+/)
      .map((size) => {
        const match = /^(\d+)[xX](\d+)$/.exec(size);
        return match && match[1] === match[2] ? Number(match[1]) : 0;
      });
    candidates.push({
      url,
      general,
      vector: ext === "svg",
      size: Math.max(...sizes),
      types: imageTypes[ext],
    });
  }
  candidates.sort((a, b) => b.general - a.general || b.vector - a.vector || b.size - a.size);
  if (!candidates.length) throw new Error("No suitable local game icon");
  return candidates[0];
}

export async function inspectGame({ slug, dist, de, en, theme, importLive }, fetcher = fetch) {
  if (typeof slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error("Invalid game slug");
  }
  if (!dist && importLive !== true) {
    throw new Error("A dist directory is required unless importing a live game");
  }
  const root = new URL("https://games.gehri.xyz/" + slug + "/");
  const directory = dist ? await realpath(dist) : null;

  function local(path, base) {
    const url = new URL(path, base);
    if (
      !url.href.startsWith(root.href) ||
      url.search ||
      url.hash ||
      !/^\/[A-Za-z0-9_./-]+$/.test(url.pathname)
    ) {
      throw new Error("Invalid path outside game scope");
    }
    return url;
  }

  async function get(url, types) {
    const response = await fetcher(url.href, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (response.status !== 200 || response.redirected) {
      throw new Error("Unexpected HTTP " + response.status + " for " + url.pathname);
    }
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!types.includes(type)) throw new Error("Unexpected content type for " + url.pathname);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length) throw new Error("Empty response for " + url.pathname);
    if (directory) {
      const file = url.pathname.slice(root.pathname.length) || "index.html";
      const path = await realpath(join(directory, file));
      if (!path.startsWith(directory + sep)) throw new Error("File outside dist directory");
      if (!Buffer.from(bytes).equals(await Bun.file(path).bytes())) {
        throw new Error("Published file mismatch for " + url.pathname);
      }
    }
    return bytes;
  }

  const bytes = await get(root, ["text/html"]);
  const page = readPage(bytes);
  const manifestURL = local(page.manifest, local(page.base ?? "./", root));
  const manifest = JSON.parse(
    new TextDecoder().decode(
      await get(manifestURL, ["application/manifest+json", "application/json"]),
    ),
  );
  const title = text(manifest?.name);
  if (!title) throw new Error("Missing game name");
  if (manifest.scope) local(manifest.scope, manifestURL);
  if (manifest.start_url) local(manifest.start_url, manifestURL);
  const icon = preferredIcon(manifest.icons, (path) => local(path, manifestURL));
  await get(icon.url, icon.types);

  const lang = (text(manifest.lang) || text(page.lang)).toLowerCase().split("-")[0];
  const description = text(manifest.description);
  const details = manifest.games;
  const copy = { de: text(de) || text(details?.de), en: text(en) || text(details?.en) };
  const style = text(theme) || text(details?.theme);
  return {
    slug,
    title,
    de: copy.de || (lang === "de" && description) || "Spiele direkt im Browser.",
    en: copy.en || (lang === "en" && description) || "Play in your browser.",
    fallbacks: ["de", "en"].filter((language) => !copy[language]),
    icon: icon.url.pathname,
    ...(style && { theme: style }),
    hash: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
  };
}
