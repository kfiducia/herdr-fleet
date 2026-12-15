// Ports on every connected computer: each listed under its own, acted on there, and one out of reach never holds up this one.
import { loadPorts } from "./mod-fixtures.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { clone, success, failure, keeping, wordsOf, timedContext } from "./helpers.mjs";


// This computer runs :3000 under /h; "light" runs :5173 under /home/jj.
const COMPUTERS = {
  "": { home: "/h", listen: "p100\ncnode\nn*:3000\n", cwd: "p100\nfcwd\nn/h/app\n", ps: "  100     1   01:00 node server.js\n" },
  light: { home: "/home/jj", listen: "p200\ncnode\nn*:5173\n", cwd: "p200\nfcwd\nn/home/jj/site\n", ps: "  200     1   02:00 node vite\n" },
};

const ok = (stdout) => (success(stdout));

// `answer(command, args, on)` may answer for a computer first; `clock.t` is the panel's time.
function computers({ unreachable = null, held = null, answer = () => null, names = ["light"], terms = [], hcRun = null, ran = [] } = {}) {
  const calls = [], opened = [], timers = [], clock = { t: 1_800_000_000_000 }, off = new Set([unreachable].filter(Boolean));
  const { element, ids } = keeping();
  const unix = (command, args, on) => {
    const m = COMPUTERS[on ?? ""];
    if (command === "pwsh" || command === "powershell") return failure("not found", 127);
    if (command === "uname") return ok("Darwin\n");
    if (command === "sh" && args.some((a) => a.includes("$HOME"))) return ok(m.home);
    if (command === "lsof") return ok(args.includes("cwd") ? m.cwd : m.listen);
    if (command === "ps") return ok(m.ps);
    return ok("");
  };
  const host = {
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock.t])); } static now() { return clock.t; } },
    appHome: () => "/app", home: () => "/h", theme: () => ({}), readTextFile: async () => null, terminals: () => terms,
    machines: () => [{ name: null, layout: "ready" }, ...names.map((name) => ({ name, layout: "ready" }))],
    shared: (key) => (key === "fleet.alias" ? { "": "dark" } : undefined),
    hc: async (args) => (args[0] === "machine" ? ok(JSON.stringify({ machines: [{ name: "light", target: "jj@light.local", state: "connected" }] }))
      : args[0] === "run" && hcRun ? hcRun(args) : failure("")),
    run: (name, args) => ran.push([name, args]),
    exec: async (command, args, options = {}) => {
      calls.push([command, ...args, options.on ?? null]);
      if (options.on && off.has(options.on)) throw new Error("light is unreachable");
      if (options.on && held) await held;
      return answer(command, args, options.on, options) ?? unix(command, args, options.on);
    },
    div: element, v_flex: element, h_flex: element, svg: element,
    Button: { new: (id) => { ids.push(id); return element(); } },
  };
  const { cx, pending, drain } = timedContext(timers, { sleep: async () => {}, open_url: (url) => opened.push(url) });
  const on = (name) => calls.filter((c) => c.at(-1) === name);
  // Runs the one-second waits a press left, as the clock passes.
  const wait = async () => { for (const [ms, fn] of timers.splice(0)) if (ms === 1000) { clock.t += ms; fn(cx); await drain(); } };
  // A read of `view` again, with `options`; `later` ms on the clock first.
  const again = async (view, options, later = 0) => {
    clock.t += later;
    view.refresh(cx, options);
    await drain();
  };
  const stop = async (view, row) => {
    view.stop([row], cx);
    await drain();
  };
  return { host, cx, calls, ids, opened, pending, drain, clock, on, off, wait, timers, again, stop };
}

const portsView = async (f) => {
  const { Ports } = await loadPorts(f.host);
  const view = new Ports();
  view.init(f.cx);
  return view;
};
const listedPorts = async (f) => {
  const view = await portsView(f);
  await f.drain();
  return view;
};
// Ports listed on this computer and light, and light's first row.
const listed = async (options) => {
  const f = computers(options);
  const view = await listedPorts(f);
  return { f, view, row: view.remote.light.list?.[0] };
};
// Stop pressed on light's row while light is still being read.
const stopWhileRead = async () => {
  const { f, view, row } = await listed();
  view.remote = { light: { ...view.remote.light, reading: f.clock.t } };
  view.stop([row], f.cx);
  return { f, view };
};
// One held read, let go by `release()`.
const holding = () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  return { held, release };
};

test("Ports lists this computer's servers and another computer's, each under its computer's name, this one first", async () => {
  const { f, view } = await listed();
  assert.deepEqual(clone(view.list.map((s) => [s.pid, s.ports, s.machine ?? null])), [[100, [3000], null]]);
  assert.deepEqual(clone(view.remote.light.list.map((s) => [s.pid, s.ports, s.machine, s.cwd])), [[200, [5173], "light", "/home/jj/site"]]);
  assert.ok(f.calls.some((c) => c[0] === "lsof" && c.at(-1) === "light"), "light's own listening sockets are asked of light");
  const texts = wordsOf(view.render(f.cx));
  const dark = texts.indexOf("dark"), light = texts.indexOf("light");
  assert.ok(dark >= 0 && light > dark, "dark's group, then light's");
  assert.ok(texts.indexOf(":3000") > dark && texts.indexOf(":3000") < light);
  assert.ok(texts.indexOf(":5173") > light);
  assert.ok(["pt-light-200", "pt-light-200-verb-0", "pt-light-200-verb-1"].every((id) => f.ids.includes(id)), "light's row keeps its Open and Stop");
});

test("Stop and Open on another computer's server act on that computer", async () => {
  const { f, view, row } = await listed();
  f.calls.length = 0;
  await f.stop(view, row);
  assert.deepEqual(clone(f.calls.find((c) => c[0] === "kill")), ["kill", "-TERM", "200", "light"], "the signal runs on light");
  assert.ok(!f.calls.some((c) => c[0] === "kill" && c.at(-1) === null), "nothing is stopped here");
  view.openPort(view.list[0], f.cx);
  await f.drain();
  assert.deepEqual(f.opened, ["http://localhost:3000"], "this computer's own server opens on its localhost");
});

// light's :5173 forwarded here: hc run starts the ssh terminal, and the next local read finds it listening.
// `taken`: another process here already listens on :5173. `dies`: ssh ends right after the list first shows it,
// and another process (pid 555) is the one listening on its port.
function forwarding({ listens = true, runs = true, taken = false, dies = false } = {}) {
  const terms = [], ran = [], started = [];
  const hcRun = (args) => {
    started.push(args);
    if (!runs) return failure("no such machine");
    const label = args[args.indexOf("--label") + 1].split("=")[1];
    terms.push({ address: "t9", state: "live", pid: 900, labels: { "fleet.forward": label } });
    return ok("t9");
  };
  const local = (args, on) => !on && !args.includes("cwd");
  const answer = (command, args, on) => {
    if (command !== "lsof" || !local(args, on)) return null;
    const base = `p100\ncnode\nn*:3000\n${taken ? "p555\ncpython\nn127.0.0.1:5173\n" : ""}`;
    if (!terms.length) return ok(base);
    if (dies) { terms.splice(0); return ok(`${base}p555\ncpython\nn127.0.0.1:5173\n`); }
    const port = terms[0].labels["fleet.forward"].split(":")[2];
    return ok(listens ? `${base}p900\ncssh\nn127.0.0.1:${port}\n` : base);
  };
  return { f: computers({ terms, ran, hcRun, answer }), terms, ran, started };
}
// light's first server opened from a fresh list (`view` given: opened again on it).
async function openLight(f, view = null) {
  const shown = view ?? await listedPorts(f);
  shown.openPort(shown.remote.light.list[0], f.cx);
  await f.drain();
  return shown;
}

test("Open on another computer's server forwards it to this computer's localhost first, over its own ssh, bound to 127.0.0.1", async () => {
  const { f, terms, started } = forwarding();
  const view = await openLight(f);
  assert.equal(started.length, 1);
  const args = started[0];
  assert.deepEqual(clone(args.slice(0, 6)), ["run", "--bg", "--no-parent", "--rm", "--name", "fwd-light-5173"]);
  assert.ok(args.includes("fleet.forward=light:5173:5173"), "the same port number here when it is free");
  assert.ok(args.includes("127.0.0.1:5173:localhost:5173"), "bound to this computer's loopback only");
  assert.ok(args.includes("ControlMaster=no") && args.includes("ExitOnForwardFailure=yes") && args.includes("BatchMode=yes"));
  assert.equal(args.at(-1), "jj@light.local", "reached the way Herdr reaches light");
  assert.deepEqual(f.opened, ["http://localhost:5173"]);
  await openLight(f, view);
  assert.equal(started.length, 1, "opened again through the forward already running");
  assert.deepEqual(f.opened, ["http://localhost:5173", "http://localhost:5173"]);
  assert.equal(terms.length, 1);
});

test("A forward shows on its server's row, not as a server of this computer, and Stop forwarding ends its terminal", async () => {
  const { f, ran } = forwarding();
  const view = await openLight(f);
  await f.again(view, { now: true });
  assert.deepEqual(clone(view.list.map((s) => s.ports)), [[3000]], "the ssh listening on :5173 here is not listed as a server");
  const texts = wordsOf(view.render(f.cx));
  assert.ok(texts.includes("here on :5173") && texts.includes("Stop forwarding"));
  view.stopForward({ address: "t9" }, f.cx);
  assert.deepEqual(clone(ran), [["terminal.kill", { terminal: "t9" }]]);
});

// One forward t9 (`label`), the panel on it, and `read(n)`: n more reads of every computer.
async function oneForward(label, options = {}) {
  const terms = [{ address: "t9", state: "live", labels: { "fleet.forward": label } }], ran = [];
  const f = computers({ terms, ran, ...options });
  const view = await listedPorts(f);
  const read = async (n = 1) => { for (const _ of Array.from({ length: n })) await f.again(view, { now: true }); };
  return { f, view, ran, read };
}
// One more read ends t9.
const endsOnNextRead = async ({ ran, read }) => { await read(); assert.deepEqual(clone(ran), [["terminal.kill", { terminal: "t9" }]]); };

test("A forward ends on the second read in a row with its port not listening there, never on an unanswered read", async () => {
  const gone = { on: false };
  const one = await oneForward("light:5173:5173", { answer: (command, args, on) => (on === "light" && gone.on && command === "lsof" && !args.includes("cwd") ? ok("") : null) });
  const set = async (on) => { gone.on = on; await one.read(); };
  assert.deepEqual(one.ran, [], "its server still runs");
  await set(true);
  assert.deepEqual(one.ran, [], "one miss is a hot restart, not an end");
  await set(false);
  await set(true);
  assert.deepEqual(one.ran, [], "a listening read in between starts the count over");
  await endsOnNextRead(one);
  const out = await oneForward("light:5173:5173", { unreachable: "light" });
  await out.read(2);
  assert.deepEqual(out.ran, [], "an unanswered read ends nothing");
});

test("A forward whose server drops out of the list but still listens is kept: what counts is the port, not the row", async () => {
  // Its folder is outside home and no terminal owns it: not listed, still listening.
  const { view, ran, read } = await oneForward("light:5173:5173", { answer: (command, args, on) => (on === "light" && command === "lsof" && args.includes("cwd") ? ok("p200\nfcwd\nn/tmp\n") : null) });
  await read(2);
  assert.deepEqual(clone(view.remote.light.list), []);
  assert.deepEqual(ran, []);
});

test("A forward to a computer Herdr no longer lists ends on the second look", async () => {
  const stray = await oneForward("gone:5173:5173");
  assert.deepEqual(stray.ran, []);
  await endsOnNextRead(stray);
});

test("A forward that never listens is ended and said; one that cannot start says why; each leaves Open directly", async () => {
  const quiet = forwarding({ listens: false });
  const view = await openLight(quiet.f);
  assert.deepEqual(quiet.f.opened, []);
  assert.deepEqual(clone(quiet.ran), [["terminal.kill", { terminal: "t9" }]]);
  assert.match(view.remote.light.said, /not forwarded, ssh to light did not connect in 9 s/);
  quiet.terms.splice(0); // the kill landed
  const texts = wordsOf(view.render(quiet.f.cx));
  assert.ok(texts.includes("Open directly"), "the old direct open stays as a fallback");
  assert.equal(view.failed["light:5173"], "http://light.local:5173");
  const refused = forwarding({ runs: false });
  const other = await openLight(refused.f);
  assert.match(other.remote.light.said, /not forwarded, no such machine/);
});

test("The port here is chosen from what listens now, and the next one up when it is taken", async () => {
  const { f, started } = forwarding({ taken: true });
  await openLight(f);
  assert.ok(started[0].includes("127.0.0.1:5174:localhost:5173"));
  assert.deepEqual(f.opened, ["http://localhost:5174"]);
});

test("Another process on the port is not the forward: when ssh ends, it says so and opens nothing", async () => {
  const { f } = forwarding({ dies: true });
  const view = await openLight(f);
  assert.deepEqual(f.opened, [], "pid 555 listening on :5173 is not our ssh");
  assert.match(view.remote.light.said, /not forwarded, ssh ended: :5173 here is taken, or light refused it/);
});

test("A computer out of reach is one quiet line and this computer's list does not wait for it", async () => {
  const { held, release } = holding();
  const slow = computers({ held });
  const { Ports } = await loadPorts(slow.host);
  const waiting = new Ports();
  waiting.init(slow.cx);
  const [remote, local] = slow.pending.splice(0);
  await local;
  assert.deepEqual(clone(waiting.list.map((s) => s.pid)), [100], "this computer's servers are shown while light still answers");
  release();
  await remote;

  const f = computers({ unreachable: "light" });
  const loaded = await loadPorts(f.host);
  const view = new loaded.Ports();
  view.init(f.cx);
  await f.drain();
  assert.deepEqual(clone(view.list.map((s) => s.pid)), [100]);
  assert.equal(view.note, null, "no error for the computer out of reach");
  assert.equal(view.remote.light.why, "unreachable");
  const texts = wordsOf(view.render(f.cx));
  assert.ok(texts.includes("light · unreachable"), "the one line every computer out of reach gets");
  assert.ok(texts.includes(":3000"));
  assert.ok(!texts.includes(":5173"));
});

test("Another computer is read once a minute at rest, at once when asked", async () => {
  const { f, view } = await listed();
  const asked = () => f.on("light").filter((c) => c[0] === "lsof" && c.includes("-iTCP")).length;
  assert.equal(asked(), 1);
  await f.again(view);
  assert.equal(asked(), 1, "the ten-second tick leaves light alone");
  await f.again(view, { history: true, now: true });
  assert.equal(asked(), 2, "Read again asks light too");
});

test("At rest another computer costs three calls a minute: its terminals' pids and its platform are asked once", async () => {
  const f = computers({ terms: [{ address: "light/t1", state: "live" }, { address: "t9", state: "live", pid: 1 }],
    answer: (command, args) => (command === "hc" ? ok(JSON.stringify({ pid: 7 })) : null) });
  const view = await listedPorts(f);
  const hcGets = f.calls.filter((c) => c[0] === "hc");
  assert.deepEqual(clone(hcGets), [["hc", "get", "light/t1", "--json", null]], "light's terminal is asked once, this computer's already has its pid");
  assert.equal(f.on("light").filter((c) => ["pwsh", "powershell", "uname"].includes(c[0])).length, 3, "one probe: pwsh, powershell, uname");
  f.calls.length = 0;
  await f.again(view, undefined, 60_000);
  assert.deepEqual(clone(f.on("light").map((c) => c[0])), ["lsof", "lsof", "ps"]);
  assert.ok(!f.calls.some((c) => c[0] === "hc"), "the pid is kept for the view");
});

test("Each Herdr command about another computer's terminal gives up after the remote limit", async () => {
  const seen = [];
  const f = computers({ terms: [{ address: "light/t1", state: "live" }],
    answer: (command, _args, _on, options) => { if (command === "hc") { seen.push(options.timeout); return ok("{}"); } return null; } });
  const { Ports } = await loadPorts(f.host);
  new Ports().init(f.cx);
  await f.drain();
  assert.deepEqual(seen, [12000]);
});

test("A computer that keeps failing is asked after 1, 2, 4 minutes, up to 10; Read again asks at once", async () => {
  const { f, view } = await listed({ unreachable: "light" });
  const tries = () => f.on("light").filter((c) => c[0] === "pwsh").length;
  const tick = async (ms) => { await f.again(view, undefined, ms); return tries(); };
  assert.equal(tries(), 1);
  assert.equal(await tick(59_000), 1);
  assert.equal(await tick(1_000), 2, "after one minute");
  assert.equal(await tick(119_000), 2);
  assert.equal(await tick(1_000), 3, "then two");
  assert.equal(await tick(239_000), 3);
  assert.equal(await tick(1_000), 4, "then four");
  for (const wait of [480_000, 600_000]) await tick(wait);
  assert.equal(await tick(599_000), 6);
  assert.equal(await tick(1_000), 7, "never more than ten minutes apart");
  await f.again(view, { now: true });
  assert.equal(tries(), 8, "Read again does not wait");
  assert.equal(await tick(60_000), 9, "and starts the waits over");
});

test("While one read of a computer runs, no second one starts", async () => {
  const { held, release } = holding();
  const f = computers({ held });
  const view = await portsView(f);
  view.refresh(f.cx, { now: true });
  view.refresh(f.cx, { now: true });
  release();
  await f.drain();
  assert.equal(f.on("light").filter((c) => c[0] === "pwsh").length, 1);
});

test("Stop on another computer leaves a pid alone when it is no longer the server its row showed", async () => {
  let recycled = false;
  const { f, view, row } = await listed({ answer: (command, _args, on) => (on === "light" && command === "ps" && recycled ? ok("  200     1   00:03 node other\n") : null) });
  recycled = true;
  f.clock.t += 40_000;
  f.calls.length = 0;
  await f.stop(view, row);
  assert.ok(!f.calls.some((c) => c[0] === "kill"), "no signal to the new process");
  assert.ok(f.on("light").some((c) => c[0] === "ps"), "its list is read again instead");
  assert.equal(view.stopping.size, 0);
});

test("A Windows computer lists its terminals' servers and stops them with taskkill there", async () => {
  const created = new Date(1_800_000_000_000 - 300_000).toISOString();
  const f = computers({ names: ["win"], terms: [{ address: "win/t2", state: "live", pid: 30 }],
    answer: (command, args, on) => {
      if (on !== "win") return null;
      const script = args.at(-1) ?? "";
      if (command === "pwsh" && script.includes("OSVersion")) return ok("Win32NT");
      if (command === "pwsh" && script.includes("Get-NetTCPConnection")) return ok('[{"pid":300,"port":8080},{"pid":400,"port":9000}]');
      if (command === "pwsh" && script.includes("Win32_Process")) return ok(JSON.stringify([{ pid: 300, ppid: 30, command: "node app.js", name: "node.exe", created }, { pid: 400, ppid: 4, command: "svchost", name: "svchost.exe", created }]));
      if (command === "pwsh" && script.includes("$HOME")) return ok("C:\\Users\\jj");
      return ok("");
    } });
  const view = await listedPorts(f);
  assert.deepEqual(clone(view.remote.win.list.map((s) => [s.pid, s.ports, s.owner, s.machine])), [[300, [8080], "win/t2", "win"]], "only the one its terminal runs");
  await f.stop(view, view.remote.win.list[0]);
  assert.deepEqual(clone(f.calls.find((c) => c[0] === "taskkill")), ["taskkill", "/PID", "300", "win"]);
});

test("A Linux computer without ss says so on its line instead of unreachable", async () => {
  const f = computers({ answer: (command, _args, on) => {
    if (on !== "light") return null;
    if (command === "uname") return ok("Linux\n");
    if (command === "ss") return failure("sh: 1: ss: not found", 127);
    return null;
  } });
  const view = await listedPorts(f);
  const texts = wordsOf(view.render(f.cx));
  assert.ok(texts.includes("light · ss is not installed"));
  assert.ok(texts.includes(":3000"));
});

test("Stop pressed while another computer is being read waits for that read, then stops", async () => {
  const { f, view } = await stopWhileRead();
  await f.wait();
  assert.equal(view.stopping.size, 1, "the row shows Stopping…");
  assert.ok(!f.calls.some((c) => c[0] === "kill"));
  view.remote = { light: { ...view.remote.light, reading: 0 } };
  await f.wait();
  assert.deepEqual(clone(f.calls.find((c) => c[0] === "kill")), ["kill", "-TERM", "200", "light"], "the press was kept");
  assert.equal(view.stopping.size, 0);
  assert.equal(view.remote.light.said, null);
});

test("Stop on a computer that does not answer says why in one line and keeps its rows", async () => {
  const { f, view, row } = await listed();
  f.off.add("light");
  await f.stop(view, row);
  assert.ok(!f.calls.some((c) => c[0] === "kill"));
  assert.equal(view.stopping.size, 0, "Stopping… does not stay");
  const texts = wordsOf(view.render(f.cx));
  assert.ok(texts.includes("light · not stopped, unreachable"));
  assert.ok(texts.includes(":5173"), "its last rows stay");
});

test("Stop pressed while a read never ends gives up after a while and says so", async () => {
  const { f, view } = await stopWhileRead();
  for (let i = 0; i < 50 && f.timers.length; i++) await f.wait();
  assert.ok(!f.calls.some((c) => c[0] === "kill"));
  assert.equal(view.stopping.size, 0);
  assert.equal(view.remote.light.said, "not stopped, it is still being read");
});

test("A terminal Herdr gives no pid for is not asked again until it goes", async () => {
  const f = computers({ terms: [{ address: "light/t1", state: "live" }], answer: (command) => (command === "hc" ? ok("{}") : null) });
  const view = await listedPorts(f);
  await f.again(view, undefined, 60_000);
  assert.equal(f.calls.filter((c) => c[0] === "hc").length, 1);
});

test("A computer's not-stopped line shows even with no rows left and goes with its next good read", async () => {
  let gone = false;
  const { f, view, row } = await listed({ answer: (command, args, on) => (on === "light" && gone && command === "lsof" && args.includes("-iTCP") ? ok("") : null) });
  gone = true;
  await f.stop(view, row);
  assert.deepEqual(clone(view.remote.light.list), []);
  assert.ok(wordsOf(view.render(f.cx)).includes("light · not stopped, that server is gone"), "said with no rows under it");
  f.off.add("light");
  await f.again(view, undefined, 60_000);
  assert.equal(view.remote.light.said, "not stopped, that server is gone", "a failed read leaves it");
  f.off.delete("light");
  await f.again(view, { now: true });
  assert.equal(view.remote.light.said, null, "a good read clears it");
  assert.ok(!wordsOf(view.render(f.cx)).some((t) => t.includes("not stopped")));
});
