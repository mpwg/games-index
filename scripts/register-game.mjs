// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from "node:util";
import { recordFor } from "./catalog.mjs";
import { inspectGame } from "./inspect-game.mjs";

// Keep this function self-contained. Cloudflare MCP executes it with its own credentials.
async function register(cloudflare, accountId, { record, fallbacks }) {
  const root = "/accounts/" + accountId + "/storage/kv/namespaces";
  async function get(path, query) {
    const reply = await cloudflare.request({ method: "GET", path, query });
    if (!reply.success || !Array.isArray(reply.result)) throw new Error("Cannot read catalog");
    return reply;
  }
  let namespace;
  for (let page = 1; ; page++) {
    const reply = await get(root, { page, per_page: 100 });
    namespace = reply.result.find(item => item.title === "games-index-catalog");
    if (namespace || page >= (reply.result_info?.total_pages ?? 1)) break;
  }
  if (!namespace?.id) throw new Error("Missing games-index-catalog namespace");
  const base = root + "/" + namespace.id;

  // A later game build may omit hand-written copy or a custom cover.
  const reply = await get(base + "/keys", { prefix: record.key });
  const previous = reply.result.find(item => item.name === record.key)?.metadata;
  if (previous) {
    for (const language of fallbacks) {
      if (typeof previous[language] === "string" && previous[language].trim()) {
        record.metadata[language] = previous[language];
      }
    }
    if (!record.metadata.theme && ["cat", "bus"].includes(previous.theme)) {
      record.metadata.theme = previous.theme;
    }
  }
  const write = await cloudflare.request({ method: "PUT", path: base + "/bulk", body: [record] });
  if (!write.success || write.result?.successful_key_count !== 1 || write.result.unsuccessful_keys?.length) {
    throw new Error("Could not confirm catalog update for " + record.key);
  }
  return record;
}

export async function prepare(args, fetcher = fetch) {
  const string = { type: "string" };
  const { values } = parseArgs({
    args,
    options: {
      slug: string, dist: string, de: string, en: string, theme: string,
      "import-live": { type: "boolean" },
    },
  });
  const importLive = values["import-live"] === true;
  if (Boolean(values.dist) === importLive) throw new Error("Pass either --dist or --import-live");
  const game = await inspectGame({ ...values, importLive }, fetcher);
  const payload = JSON.stringify({ record: recordFor(game), fallbacks: game.fallbacks });
  return `async () => (${register.toString()})(cloudflare, accountId, ${payload})`;
}

if (import.meta.main) {
  console.log(await prepare(Bun.argv.slice(2)));
}
