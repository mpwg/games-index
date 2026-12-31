// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "./register-game.mjs";
import { readCatalog } from "./catalog.mjs";
import { respond } from "../router.mjs";

const manifest = {
  name: "Meadow",
  icons: [{ src: "./sky.svg" }],
  games: { de: "Sammle Blüten.", en: "Pick flowers." },
};

function files(meta = manifest) {
  return {
    "": ['<link rel="manifest" href="./app.json">', "text/html"],
    "app.json": [JSON.stringify(meta), "application/json"],
    "sky.svg": ["<svg/>", "image/svg+xml"],
  };
}

function site(data) {
  return async url => {
    const [body, type] = data[url.split("/").pop()];
    return new Response(body, { headers: { "content-type": type } });
  };
}

function mockApi() {
  const games = new Map([["game:meadow-2", { title: "Keep me" }]]);
  const writes = [];
  const root = "/accounts/demo/storage/kv/namespaces";
  const request = async ({ method, path, body, query }) => {
    if (method === "GET" && path === root) {
      return { success: true, result: query.page === 1 ? [{ title: "other", id: "x" }]
        : [{ title: "games-index-catalog", id: "catalog" }], result_info: { total_pages: 2 } };
    }
    if (method === "GET" && path === root + "/catalog/keys") {
      expect(query.prefix).toBe("game:meadow");
      return { success: true, result: [...games].map(([name, metadata]) => ({ name, metadata })) };
    }
    if (method === "PUT" && path === root + "/catalog/bulk") {
      expect(body.length).toBe(1);
      const [entry] = body;
      writes.push(entry);
      games.set(entry.key, entry.metadata);
      return { success: true, result: { successful_key_count: 1, unsuccessful_keys: [] } };
    }
    throw new Error("Unrecognized request");
  };
  return { request, writes, games };
}

// Run the exact generated program against a simulated Cloudflare MCP environment.
function run(code, api) {
  return new Function("cloudflare", "accountId", "return (" + code + ")()")(api, "demo");
}

const existing = ["--slug", "meadow", "--import-live"];

test("a verified deployment adds a working card and redirect without editing the shelf", async () => {
  const dist = await mkdtemp(join(tmpdir(), "catalog-"));
  const api = mockApi();
  const data = files();
  const kv = {
    async list() {
      const keys = [...api.games].map(([name, metadata]) => ({ name, metadata }));
      return { list_complete: true, keys };
    },
  };
  const page = path => respond(new Request("https://games.gehri.xyz" + path),
    "{{SHELVES}}", () => readCatalog(kv));
  try {
    expect(await (await page("/")).text()).not.toContain("/meadow/");
    for (const [file, [bytes]] of Object.entries(data)) {
      await Bun.write(join(dist, file || "index.html"), bytes);
    }
    const args = ["--slug", "meadow", "--dist", dist];
    const code = await prepare(args, site(data));
    await run(code, api);
    expect(api.writes[0].value).toMatch(/^[a-f0-9]{64}$/);
    expect(api.writes[0].metadata.theme).toBeUndefined();
    expect(await (await page("/?lang=de")).text()).toContain("Sammle Blüten.");
    expect(await (await page("/?lang=en")).text()).toContain("Pick flowers.");
    expect((await page("/meadow?start=1")).headers.get("location"))
      .toBe("https://games.gehri.xyz/meadow/?start=1");
    data[""][0] += "new revision";
    await expect(prepare(args, site(data))).rejects.toThrow(/mismatch/);
    expect(api.writes.length).toBe(1);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test("releases replace only the exact game, keep translations and update explicit text", async () => {
  const api = mockApi();
  await run(await prepare([...existing, "--theme", "bus"], site(files())), api);
  const updated = files({ ...manifest, name: "Meadow 2", games: { en: "Fly!" } });
  await run(await prepare(existing, site(updated)), api);
  expect(api.games.size).toBe(2);
  expect(api.games.get("game:meadow-2")).toEqual({ title: "Keep me" });
  expect(api.games.get("game:meadow")).toMatchObject({
    title: "Meadow 2", theme: "bus", de: "Sammle Blüten.", en: "Fly!",
  });
});

test("treat manifest strings as data when building an MCP call", async () => {
  const api = mockApi();
  const name = '`${throwError()}` \\ "}); throw Error(2); //';
  await run(await prepare(existing, site(files({ ...manifest, name }))), api);
  expect(api.games.get("game:meadow").title).toBe(name);
});

test("reject missing artifacts, invalid arguments and failed API responses", async () => {
  await expect(prepare(["--slug", "meadow"], site(files()))).rejects.toThrow(/dist/);
  await expect(prepare([...existing, "--dist", "/tmp"], site(files()))).rejects.toThrow(/dist/);
  await expect(prepare([...existing, "--bogus"], site(files()))).rejects.toThrow();
  const code = await prepare(existing, site(files()));
  const request = mockApi().request;
  await expect(run(code, { request: async () => ({ success: true, result: [] }) }))
    .rejects.toThrow(/namespace/);
  for (const failed of ["/keys", "/bulk"]) {
    await expect(run(code, {
      request: async args => args.path.endsWith(failed)
        ? { success: false, result: null } : request(args),
    })).rejects.toThrow();
  }
  await expect(run(code, { request: async args => args.method === "PUT"
    ? { success: true, result: { successful_key_count: 0, unsuccessful_keys: ["game:meadow"] } }
    : request(args) })).rejects.toThrow();
});
