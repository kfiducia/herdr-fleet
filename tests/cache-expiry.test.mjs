// Fleet: the warning for a big idle Claude session whose prompt cache is about to run out.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load, clone } from "./helpers.mjs";

const M = "fleet-spaces/cache-expiry.js";
const names = ["cacheIn", "cacheDue", "cacheWarning", "cacheCheck", "CACHE_BIG", "CACHE_WARN_MS"];
const T0 = Date.parse("2026-12-09T10:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

// Lines in Claude Code's key order: `message` (and its usage) first, then `type`, then the reply's timestamp.
const usage = (read, write, ttl) => ({ input_tokens: 2, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: 50,
  output_tokens_details: { thinking_tokens: 0 },
  cache_creation: { ephemeral_1h_input_tokens: ttl === "1h" ? write : 0, ephemeral_5m_input_tokens: ttl === "5m" ? write : 0 } });
const reply = (at, { read = 150000, write = 7000, ttl = "1h" } = {}) => JSON.stringify({
  parentUuid: "p", isSidechain: false,
  message: { role: "assistant", content: [{ type: "text", text: "ok" }], usage: usage(read, write, ttl) },
  requestId: "r", type: "assistant", uuid: "u", timestamp: iso(at),
});
const turnEnd = (at) => JSON.stringify({ type: "system", subtype: "turn_duration", timestamp: iso(at) });
// Written while it sits idle, or later still: not an API call on its cache.
const away = (at) => JSON.stringify({ type: "system", subtype: "away_summary", content: "…", timestamp: iso(at) });
const prLink = (at) => JSON.stringify({ type: "pr-link", url: "https://example.invalid/pr/1", timestamp: iso(at) });
// A sub-agent's result: its usage is not quoted, but it is the sub-agent's cache, written for five minutes.
const subAgent = (at) => JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: "done" }] },
  toolUseResult: { usage: { output_tokens_details: {}, ...usage(0, 12619, "5m") } }, timestamp: iso(at) });
// A tool's output that quotes a transcript: JSON-escaped, so never taken for Claude Code's own fields.
const quoted = (at) => JSON.stringify({ type: "user", timestamp: iso(at), message: { content: [{ type: "tool_result", content: '"usage":{"input_tokens":1,"cache_read_input_tokens":999999} "subtype":"compact_boundary"' }] } });
const compacted = (at) => JSON.stringify({ type: "system", subtype: "compact_boundary", timestamp: iso(at), compactMetadata: { trigger: "auto", preTokens: 157000 } });

// What cacheIn finds in the last reply of the usual fixture, sent at `at`.
const big = (at, more = {}) => ({ tokens: 157002, ttl: "1h", at, compacted: false, ...more });

const runSh = (command, args) => new Promise((resolve) => execFile(command, args, (error, stdout) => resolve({ code: error ? error.code ?? 1 : 0, stdout })));

async function grepped(lines) {
  const dir = await mkdtemp(join(tmpdir(), "fleet-cache-"));
  try {
    const file = join(dir, "s.jsonl");
    await writeFile(file, lines.join("\n") + "\n");
    const { transcriptApi } = await load("fleet-spaces/platform-transcripts.js", ["transcriptApi"]);
    return await transcriptApi("macos", runSh).cache(file);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test("the transcript's last reply gives the context size, the cache lifetime and when it was sent", async () => {
  const { cacheIn } = await load(M, names);
  const r = await grepped([reply(T0 - 60000, { read: 1000 }), reply(T0), turnEnd(T0 + 400), quoted(T0 + 500)]);
  assert.equal(r.code, 0);
  assert.deepEqual(clone(cacheIn(r.stdout)), big(T0));
});

test("lines written while idle and a sub-agent's usage leave the reply's time, size and lifetime alone", async () => {
  const { cacheIn } = await load(M, names);
  const idle = await grepped([reply(T0), turnEnd(T0 + 400), away(T0 + 181000), prLink(T0 + 3275000)]);
  assert.deepEqual(clone(cacheIn(idle.stdout)), big(T0));
  const sub = await grepped([reply(T0 - 5000), subAgent(T0)]);
  assert.deepEqual(clone(cacheIn(sub.stdout)), big(T0 - 5000));
});

test("a reply that only read the cache keeps the lifetime the last write set, and none known is null", async () => {
  const { cacheIn } = await load(M, names);
  const r = await grepped([reply(T0, { write: 5000 }), reply(T0 + 1000, { write: 0, read: 160000 })]);
  assert.deepEqual(clone(cacheIn(r.stdout)), { tokens: 160002, ttl: "1h", at: T0 + 1000, compacted: false });
  assert.equal(cacheIn((await grepped([reply(T0, { write: 0 })])).stdout).ttl, null);
});

test("a compaction after the last reply means nothing big is left to lose", async () => {
  const { cacheIn } = await load(M, names);
  const r = await grepped([reply(T0), turnEnd(T0 + 1), compacted(T0 + 2)]);
  assert.equal(cacheIn(r.stdout).compacted, true);
  const after = await grepped([reply(T0), compacted(T0 + 2), reply(T0 + 5000, { read: 20000, write: 4000 })]);
  assert.deepEqual(clone(cacheIn(after.stdout)), { tokens: 24002, ttl: "1h", at: T0 + 5000, compacted: false });
});

test("a five-minute cache and a file with no reply are told apart", async () => {
  const { cacheIn } = await load(M, names);
  assert.equal(cacheIn((await grepped([reply(T0, { ttl: "5m" })])).stdout).ttl, "5m");
  assert.equal(cacheIn((await grepped([turnEnd(T0), subAgent(T0)])).stdout), null);
  assert.equal(cacheIn(""), null);
});

test("the warning shows only in the last minutes of a big, idle, uncompacted hour-long cache", async () => {
  const { cacheDue, CACHE_BIG, CACHE_WARN_MS } = await load(M, names);
  const th = { kind: "claude", cache: { tokens: 157000, ttl: "1h", at: T0, compacted: false } };
  const idle = { address: "t1", status: "idle" };
  const edge = T0 + 3600000 - CACHE_WARN_MS;
  assert.equal(cacheDue(idle, th, edge - 1), null, "too early");
  assert.deepEqual(clone(cacheDue(idle, th, edge)), { left: CACHE_WARN_MS, tokens: 157000, until: T0 + 3600000, at: T0 });
  assert.equal(cacheDue(idle, th, T0 + 3600000), null, "already gone: nothing left to save");
  assert.ok(cacheDue({ ...idle, status: "done" }, th, edge + 1));
  assert.ok(cacheDue({ ...idle, status: "blocked" }, th, edge + 1), "waiting on you lets it run out too");
  assert.equal(cacheDue({ ...idle, status: "working" }, th, edge + 1), null);
  assert.equal(cacheDue({ ...idle, sub: true }, th, edge + 1), null);
  assert.equal(cacheDue(idle, { ...th, kind: "codex" }, edge + 1), null);
  assert.equal(cacheDue(idle, { ...th, cache: { ...th.cache, tokens: CACHE_BIG - 1 } }, edge + 1), null);
  assert.equal(cacheDue(idle, { ...th, cache: { ...th.cache, compacted: true } }, edge + 1), null);
  assert.equal(cacheDue(idle, { ...th, cache: { ...th.cache, ttl: "5m" } }, T0 + 1), null);
  assert.equal(cacheDue(idle, null, edge + 1), null);
});

test("one toast per idle spell, and the rows redraw as the minutes count down", async () => {
  const { cacheCheck, cacheWarning, cacheDue } = await load(M, names);
  const list = [{ address: "t1", status: "idle", name: "Fury" }, { address: "t2", status: "working" }];
  const big = () => ({ kind: "claude", cache: { tokens: 180000, ttl: "1h", at: T0, compacted: false } });
  // t2 is as big and as old, but working: no warning.
  const threads = { t1: big(), t2: big() };
  const now = T0 + 52 * 60000;
  const first = cacheCheck(list, threads, now);
  assert.equal(first.toasts.length, 1);
  assert.match(first.toasts[0].title, /Fury/);
  assert.deepEqual(clone(first.toasts[0].action), { name: "pane.focus", args: { terminal: "t1", label: "Go there" } });
  assert.equal(first.sig, "t1:8");
  const again = cacheCheck(list, threads, now + 60000, first.told);
  assert.equal(again.toasts.length, 0);
  assert.equal(again.sig, "t1:7");
  // A new turn and a new idle spell: a new key, so it may toast again.
  const later = { ...threads, t1: { ...threads.t1, cache: { ...threads.t1.cache, at: T0 + 3600000 } } };
  assert.equal(cacheCheck(list, later, now + 3600000, again.told).toasts.length, 1);
  // A moment of work in between: still the same idle spell, no second toast.
  const flicker = cacheCheck([{ ...list[0], status: "working" }], threads, now + 30000, first.told);
  assert.equal(cacheCheck(list, threads, now + 60000, flicker.told).toasts.length, 0);
  assert.equal(cacheCheck(list, threads, T0 + 3600000, first.told).told.length, 0, "keys go once that cache has run out");
  assert.equal(cacheWarning(cacheDue(list[0], threads.t1, now)).text, "Cache expires in 8m · 180k tokens");
  assert.equal(cacheWarning(null), null);
});

test("/clear in the same Claude process moves the thread to its new conversation", async () => {
  const { loadFindThreads } = await import("./mod-fixtures.mjs");
  let session = "aaa", located = 0;
  const threadsHere = await loadFindThreads({
    home: () => "/tmp/me",
    exec: async (command, args) => {
      if (command === "wc") return { code: 0, stdout: `10 ${args[1]}\n` };
      if (command === "sh" && args.length === 5) { located += 1; return { code: 0, stdout: `claude\t{"sessionId":"${session}","cwd":"/w"}\n` }; }
      return { code: 0, stdout: "" };
    },
  });
  const list = [{ address: "t1", app: "claude" }], { findThreads } = threadsHere;
  const first = await findThreads(list, {}, [{ address: "t1", status: "idle", turn: 1, foreground: { pid: 7 } }]);
  assert.match(first.t1.file, /aaa\.jsonl$/);
  session = "bbb";
  const after = await findThreads(list, first, [{ address: "t1", status: "working", turn: 2, foreground: { pid: 7 } }]);
  assert.match(after.t1.file, /bbb\.jsonl$/);
  assert.equal(located, 2);
});
