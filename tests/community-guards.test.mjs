import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

let mockDb = null;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") {
      return { url: "data:text/javascript,export const env = new Proxy({}, { get: (_, k) => k === 'DB' ? globalThis.__mockCommunityDb : undefined });", shortCircuit: true };
    }
    if (specifier === "./db" && context.parentURL?.endsWith(".ts")) {
      return nextResolve("./db.ts", context);
    }
    return nextResolve(specifier, context);
  },
});

Object.defineProperty(globalThis, "__mockCommunityDb", {
  configurable: true,
  get: () => mockDb,
});

const { relativeTime } = await import("../lib/db.ts");
const { getIndexData, getPublicIndexEntries } = await import("../lib/community.ts");
const { inferredImageContentType, isSyncDue } = await import("../lib/discord.ts");

test("relativeTime handles invalid date strings without throwing RangeError", () => {
  assert.doesNotThrow(() => relativeTime("not-a-date"));
  assert.equal(relativeTime("not-a-date"), "");
  assert.equal(relativeTime(""), "");
});

test("inferredImageContentType rejects extensionless filenames like png or dir/jpg", () => {
  assert.equal(inferredImageContentType("png"), null);
  assert.equal(inferredImageContentType("dir/jpg"), null);
  assert.equal(inferredImageContentType(".png"), null);
  assert.equal(inferredImageContentType("photo.PNG"), "image/png");
  assert.equal(inferredImageContentType("dir/render.webp"), "image/webp");
});

test("isSyncDue returns true when stored last_success timestamp is invalid", async () => {
  const db = {
    prepare: () => ({
      first: async () => ({ value: "corrupted-timestamp" }),
    }),
    batch: async () => [],
  };

  assert.equal(await isSyncDue(db, 15), true);
});

test("getIndexData matches exact JSON tags and getPublicIndexEntries guards NaN limits", async () => {
  const boundCalls = [];
  mockDb = {
    batch: async () => [],
    prepare: (sql) => ({
      bind: (...args) => {
        boundCalls.push({ sql, args });
        return {
          all: async () => ({ results: [] }),
          first: async () => ({ count: 0 }),
        };
      },
      all: async () => ({ results: [] }),
      first: async () => ({ count: 0 }),
    }),
  };

  await getIndexData({ tag: "esp32" });
  const tagCall = boundCalls.find((c) => c.sql.includes("LOWER(tags_json)"));
  assert.ok(tagCall);
  assert.equal(tagCall.args[0], '%"esp32"%');

  boundCalls.length = 0;
  await getPublicIndexEntries(Number.NaN);
  const limitCall = boundCalls.find((c) => c.sql.includes("LIMIT ?"));
  assert.equal(limitCall?.args[0], 1000);
});
