// SPDX-License-Identifier: AGPL-3.0-or-later
const prefix = "game:";
const cacheKey = "https://games.gehri.xyz/.internal/shelf-v1";
const freshMs = 60_000;
const staleMs = 86_400_000;

export function isSlug(slug) {
  return typeof slug === "string" && slug.length <= 63 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

function card(slug, fields) {
  if (!isSlug(slug) || !fields) return null;
  const { title, de, en, icon, theme } = fields;
  if (![title, de, en, icon].every(v => typeof v === "string" && v.trim())) return null;
  if (!icon.startsWith("/" + slug + "/") ||
      !/^\/(?:[\w.-]+\/)+[\w.-]+\.(?:png|svg|jpg|webp|avif|ico)$/.test(icon) ||
      icon.split("/").some(part => part === ".." || part === ".")) return null;
  if (theme !== undefined && theme !== "bus" && theme !== "cat") return null;
  return { title, de, en, icon, ...(theme && { theme }) };
}

export function recordFor({ slug, hash, ...fields }) {
  const metadata = card(slug, fields);
  if (!metadata || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid game record");
  if (new TextEncoder().encode(JSON.stringify(metadata)).length > 1024) {
    throw new Error("Catalog metadata exceeds the KV limit of 1024 bytes");
  }
  return { key: prefix + slug, value: hash, metadata };
}

async function listGames(kv) {
  const games = new Map();
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    for (const { name, metadata } of page.keys) {
      if (!name.startsWith(prefix)) continue;
      const slug = name.slice(prefix.length);
      const fields = card(slug, metadata);
      if (fields) games.set(slug, { slug, ...fields });
    }
    if (page.list_complete) break;
    if (!page.cursor || page.cursor === cursor) throw new Error("Incomplete KV listing");
    cursor = page.cursor;
  } while (cursor);
  return [...games.values()].sort((a, b) => a.title.localeCompare(b.title, "de"));
}

// Cache the language-neutral snapshot only. The public response stays personalized.
export async function readCatalog(kv, cache, now = Date.now()) {
  const snapshot = await cache?.match(cacheKey).then(r => r?.json()).catch(() => undefined);
  const age = now - snapshot?.time;
  if (age < freshMs) return snapshot.games;
  let games;
  try {
    games = await listGames(kv);
  } catch (error) {
    if (age < staleMs) return snapshot.games;
    throw error;
  }
  if (cache) {
    const response = Response.json({ time: now, games }, {
      headers: { "Cache-Control": "public, max-age=" + staleMs / 1000 },
    });
    await cache.put(cacheKey, response).catch(() => {});
  }
  return games;
}
