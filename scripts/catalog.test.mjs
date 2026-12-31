// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { readCatalog, recordFor } from "./catalog.mjs";

const metadata = { title: "Star", de: "Zähle.", en: "Count.", icon: "/star-3/v1/sky.svg" };
const star = { slug: "star-3", ...metadata };
const hash = "d".repeat(64);

test("publish just the display fields as metadata, using one stable key per slug", () => {
  expect(recordFor({ ...star, hash, extra: true })).toEqual({
    key: "game:star-3", value: hash, metadata,
  });
  for (const change of [
    { slug: "Star" }, { slug: "../star-3" }, { hash: "" }, { title: "" }, { de: null },
    { icon: "/other/icon.png" }, { icon: "/star-3/../icon.svg" }, { icon: "/star-3/%2ficon.svg" },
    { icon: "/star-3/web.js" }, { en: "ü".repeat(520) },
  ]) {
    expect(() => recordFor({ ...star, hash, ...change })).toThrow();
  }
});

test("page through KV, isolate malformed entries and sort valid games by title", async () => {
  const apple = { title: "Apple", de: "Iss.", en: "Eat.", icon: "/x/icon.png", theme: "cat" };
  const seen = [];
  const kv = {
    async list({ prefix, cursor }) {
      seen.push([prefix, cursor]);
      if (!cursor) return { list_complete: false, cursor: "more", keys: [
        { name: "game:star-3", metadata }, { name: "game:missing" },
        { name: "game:broken", metadata }, { name: "other:x", metadata: apple },
      ] };
      return { list_complete: true, keys: [{ name: "game:x", metadata: apple }] };
    },
  };
  expect(await readCatalog(kv)).toEqual([{ slug: "x", ...apple }, star]);
  expect(seen).toEqual([["game:", undefined], ["game:", "more"]]);
});

test("cache a complete catalog, refresh without a rebuild and tolerate a temporary outage", async () => {
  let reply;
  const cache = {
    async put(key, response) { reply = response.clone(); },
    async match() { return reply?.clone(); },
  };
  let calls = 0;
  let offline = false;
  const keys = [{ name: "game:star-3", metadata }];
  const kv = {
    async list() {
      calls++;
      if (offline) throw new Error("offline");
      return { list_complete: true, keys };
    },
  };
  expect(await readCatalog(kv, cache, 0)).toEqual([star]);
  keys.push({ name: "game:y", metadata: { ...metadata, title: "Wind", icon: "/y/i.png" } });
  expect(await readCatalog(kv, cache, 1000)).toEqual([star]);
  expect(calls).toBe(1);
  expect((await readCatalog(kv, cache, 61000)).map(g => g.slug)).toEqual(["star-3", "y"]);
  offline = true;
  expect(await readCatalog(kv, cache, 122000)).toHaveLength(2);
  await expect(readCatalog(kv, cache, 90000000)).rejects.toThrow("offline");
  await expect(readCatalog(kv)).rejects.toThrow("offline");
});

test("never cache an incomplete read, and a cache failure does not hide live games", async () => {
  const keys = [{ name: "game:star-3", metadata }];
  const error = async () => { throw new Error("cache unavailable"); };
  const bad = { list: async () => ({ keys, list_complete: false }) };
  await expect(readCatalog(bad)).rejects.toThrow();
  const kv = { list: async () => ({ keys, list_complete: true }) };
  expect(await readCatalog(kv, { match: error, put: error })).toEqual([star]);
});

test("an unfamiliar cover theme still shows the game with default artwork", async () => {
  const fields = { ...metadata, theme: "citrus" };
  const kv = { list: async () => ({
    keys: [{ name: "game:star-3", metadata: fields }], list_complete: true,
  }) };
  expect(await readCatalog(kv)).toEqual([star]);
  expect(recordFor({ ...star, theme: "citrus", hash }).metadata).toEqual(metadata);
});
