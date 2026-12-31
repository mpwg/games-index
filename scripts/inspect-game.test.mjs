// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectGame } from "./inspect-game.mjs";

const html = '<html lang="de-AT"><link href="./v-123/app.webmanifest" rel="manifest"></html>';
const manifest = {
  name: "Busbande",
  description: "Fahrgäste abholen.",
  scope: "../",
  start_url: "../",
  icons: [
    { src: "small.png", sizes: "192x192" },
    { src: "large.png", sizes: "512x512", type: "image/png" },
    { src: "mask.png", sizes: "1024x1024", purpose: "maskable" },
  ],
};
const live = { slug: "busbande", importLive: true };
const image = new Uint8Array([0x89, 80, 78, 71, 0, 0xff]);
function fixture(slug = "busbande", meta = manifest, document = html) {
  const files = {
    "": [document, "text/html; charset=utf-8"],
    "v-123/app.webmanifest": [JSON.stringify(meta), "application/manifest+json"],
    "v-123/large.png": [image, "image/png"],
    "icon.svg": ["<svg/>", "image/svg+xml"],
  };
  const fetcher = async (input, options) => {
    const url = new URL(input);
    if (!url.href.startsWith("https://games.gehri.xyz/" + slug + "/")) {
      throw new Error("Unapproved network request");
    }
    if (options.method !== "GET" || options.redirect !== "error") throw new Error("Unsafe request");
    const file = files[url.pathname.slice(slug.length + 2)];
    if (!file) return new Response(null, { status: 404 });
    return new Response(file[0], { headers: { "Content-Type": file[1] } });
  };
  return { files, fetcher };
}

test("resolve versioned manifests and choose the largest general-purpose icon", async () => {
  const { fetcher } = fixture();
  expect(await inspectGame(live, fetcher)).toEqual({
    slug: "busbande",
    title: "Busbande",
    de: "Fahrgäste abholen.",
    en: "Play in your browser.",
    icon: "/busbande/v-123/large.png",
    fallbacks: ["de", "en"],
    hash: createHash("sha256").update(html).digest("hex"),
  });
});

test("prefer SVG and merge explicit text over translated manifest details", async () => {
  const { fetcher } = fixture("mauzdoku", {
    ...manifest,
    games: { de: "Finde Katzen.", en: "Find cats.", theme: "cat" },
    icons: [...manifest.icons, { src: "../icon.svg", sizes: "any" }],
  });
  const result = await inspectGame(
    { slug: "mauzdoku", importLive: true, de: "Katzen suchen!" },
    fetcher,
  );
  expect(result).toMatchObject({
    de: "Katzen suchen!",
    en: "Find cats.",
    theme: "cat",
    fallbacks: [],
    icon: "/mauzdoku/icon.svg",
  });
});

test("use the description only for its own language", async () => {
  const { fetcher } = fixture("busbande", {
    ...manifest,
    lang: "en-GB",
    description: "Free the bus.",
  });
  expect(await inspectGame({ ...live, theme: "bus" }, fetcher)).toMatchObject({
    de: "Spiele direkt im Browser.",
    en: "Free the bus.",
    theme: "bus",
    fallbacks: ["de", "en"],
  });
});

test("identify each language that lacks a catalog-specific description", async () => {
  const { fetcher } = fixture("busbande", { ...manifest, games: { en: "Find the bus.", de: " " } });
  expect((await inspectGame(live, fetcher)).fallbacks).toEqual(["de"]);
  const germanOnly = { ...live, de: "Fahrgäste abholen.", en: " " };
  expect((await inspectGame(germanOnly, fixture().fetcher)).fallbacks).toEqual(["en"]);
});

test("existing games require an explicit live import regardless of name", async () => {
  for (const slug of ["busbande", "mauzdoku", "space-2"]) {
    const { fetcher } = fixture(slug);
    for (const importLive of [undefined, false, "true"]) {
      await expect(inspectGame({ slug, importLive }, fetcher)).rejects.toThrow(/dist/);
    }
    expect((await inspectGame({ slug, importLive: true }, fetcher)).slug).toBe(slug);
  }
});

test("verify the local bytes of the entry, manifest and icon before registering a new game", async () => {
  const { files, fetcher } = fixture("space-2");
  const dist = await mkdtemp(join(tmpdir(), "inspect-game-"));
  const options = { slug: "space-2", dist };
  try {
    for (const [file, [bytes]] of Object.entries(files))
      await Bun.write(join(dist, file || "index.html"), bytes);
    expect((await inspectGame(options, fetcher)).icon).toBe("/space-2/v-123/large.png");
    for (const file of ["", "v-123/app.webmanifest", "v-123/large.png"]) {
      const path = join(dist, file || "index.html");
      await Bun.write(path, "outdated");
      await expect(inspectGame(options, fetcher)).rejects.toThrow(/mismatch/i);
      await Bun.write(path, files[file][0]);
    }
    await rm(join(dist, "v-123/large.png"));
    await symlink(import.meta.path, join(dist, "v-123/large.png"));
    await expect(inspectGame(options, fetcher)).rejects.toThrow(/outside/i);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test("reject malformed names even on live import", async () => {
  for (const slug of ["", "bad/name", "a..", "-a", "UPPER"]) {
    await expect(inspectGame({ slug, importLive: true }, fixture(slug).fetcher)).rejects.toThrow(
      /slug/i,
    );
  }
});

test("never follow links out of the game's scope", async () => {
  for (const link of [
    "../other/manifest.json",
    "https://example.com/manifest",
    "/busbande/%2e%2e/test",
    "./a%2fb",
  ]) {
    const { fetcher } = fixture("busbande", manifest, '<link rel="manifest" href="' + link + '">');
    await expect(inspectGame(live, fetcher)).rejects.toThrow(/scope|path/i);
  }
  for (const change of [
    { scope: "../../" },
    { start_url: "/other/" },
    { icons: [{ src: "//other.test/o.png" }] },
  ]) {
    const { fetcher } = fixture("busbande", { ...manifest, ...change });
    await expect(inspectGame(live, fetcher)).rejects.toThrow(/scope|icon/i);
  }
});

test("reject missing resources, wrong media types and malformed metadata", async () => {
  for (const path of ["", "v-123/app.webmanifest", "v-123/large.png"]) {
    const { files, fetcher } = fixture();
    files[path][1] = "text/plain";
    await expect(inspectGame(live, fetcher)).rejects.toThrow(/type/i);
    delete files[path];
    await expect(inspectGame(live, fetcher)).rejects.toThrow(/404/);
  }
  for (const change of [{ name: " " }, { icons: [{ src: "logo.js" }] }, { icons: [] }]) {
    const { fetcher } = fixture("busbande", { ...manifest, ...change });
    await expect(inspectGame(live, fetcher)).rejects.toThrow(/name|icon/i);
  }
});
