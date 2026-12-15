// Fleet (renamed from resume-list.js when kanso 4.2 brought its own): past Claude Code conversations on this computer, for Resume. Pure apart from the script it
// hands to exec: Claude Code keeps each conversation as ~/.claude/projects/<folder>/<id>.jsonl, its
// title as an "ai-title" (or a "custom-title" you gave it) line, and every line carries the cwd.

// Reads the newest transcripts, skips ones a live claude process is still on (~/.claude/sessions/<pid>.json),
// and prints one JSON line each: { id, cwd, title, prompt, at }. Only the matching lines are parsed,
// so a 20 MB transcript costs a few searches. With words (argv 4): only the conversations where each was said by you or
// by Claude, or is in the title or the folder, with `said`, the words around the first one. What a tool printed does not count.
// A search stops after 15 s with a { cut } line: newest first, so only older ones were left out.
export const LIST_PY = String.raw`import json, mmap, os, re, sys, time
home, days, most = sys.argv[1] or os.path.expanduser("~"), float(sys.argv[2]), int(sys.argv[3])
words = sys.argv[4].lower().split() if len(sys.argv) > 4 else []
start = time.time()
def text_of(r):
    m = r.get("message")
    c = m.get("content") if isinstance(m, dict) else None
    if isinstance(c, list): c = " ".join(x.get("text", "") for x in c if isinstance(x, dict) and x.get("type") == "text")
    return c if isinstance(c, str) else ""
def said_in(data, left):
    low = data.decode("utf-8", "replace").lower()
    if not all(json.dumps(w, ensure_ascii=False)[1:-1] in low for w in left): return None
    first = ""
    for line in data.split(b"\n"):
        if b'"type":"user"' not in line and b'"type":"assistant"' not in line: continue
        try: r = json.loads(line)
        except Exception: continue
        if not isinstance(r, dict) or r.get("type") not in ("user", "assistant") or r.get("isMeta"): continue
        text = " ".join(text_of(r).split()); lower = text.lower()
        hit = [w for w in left if w in lower]
        if not hit: continue
        if not first: i = lower.find(hit[0]); first = text[max(0, i - 40):i + 80]
        left = [w for w in left if w not in hit]
        if not left: return first
    return None
root = os.path.join(home, ".claude", "projects")
live = set()
sdir = os.path.join(home, ".claude", "sessions")
for f in (os.listdir(sdir) if os.path.isdir(sdir) else []):
    if not f.endswith(".json"): continue
    try:
        d = json.load(open(os.path.join(sdir, f)))
        os.kill(int(d["pid"]), 0)
        live.add(d.get("sessionId"))
    except Exception: pass
cut = time.time() - days * 86400
found = []
for d in (os.listdir(root) if os.path.isdir(root) else []):
    p = os.path.join(root, d)
    if not os.path.isdir(p): continue
    for f in os.listdir(p):
        if not f.endswith(".jsonl"): continue
        fp = os.path.join(p, f)
        try: st = os.stat(fp)
        except OSError: continue
        if st.st_mtime >= cut and st.st_size > 0 and f[:-6] not in live: found.append((st.st_mtime, fp))
found.sort(reverse=True)
shown = 0
for at, fp in found:
    if shown >= most: break
    if words and time.time() - start > 15: print(json.dumps({"cut": True})); break
    try:
        fh = open(fp, "rb"); mm = mmap.mmap(fh.fileno(), 0, access=mmap.ACCESS_READ)
    except Exception: continue
    def at_line(i):
        s = mm.rfind(b"\n", 0, i) + 1; e = mm.find(b"\n", i)
        try: return json.loads(mm[s:len(mm) if e < 0 else e])
        except Exception: return {}
    title = None
    for key in (b'"type":"custom-title"', b'"type":"ai-title"', b'"type":"summary"'):
        i = mm.rfind(key)
        if i >= 0:
            r = at_line(i); title = r.get("customTitle") or r.get("aiTitle") or r.get("summary")
            if title: break
    i = mm.find(b'"cwd":"'); cwd = at_line(i).get("cwd") if i >= 0 else None
    prompt, i, tries = None, 0, 0
    while prompt is None and tries < 40:
        i = mm.find(b'"type":"user"', i)
        if i < 0: break
        r = at_line(i); i += 1; tries += 1
        c = text_of(r)
        if c.strip() and not c.lstrip().startswith("<") and not r.get("isMeta"): prompt = c.strip()[:200]
    left = [w for w in words if w not in ((title or "") + " " + (cwd or "")).lower()]
    said = said_in(mm[:], left) if left else ""
    mm.close(); fh.close()
    if said is None or not cwd or not (title or prompt) or re.match(r"/(private/)?(tmp|var/folders)/", cwd): continue
    print(json.dumps({"id": os.path.basename(fp)[:-6], "cwd": cwd, "title": title, "prompt": prompt, "at": int(at * 1000), "said": said}))
    shown += 1
`;

export const DAYS = 90;
export const MOST = 200;
// Shorter than this, everything matches: titles and folders only.
export const SEARCH_MIN = 3;
export const SEARCH_WAIT_MS = 350;

const isId = (id) => /^[0-9a-f-]{36}$/.test(String(id ?? ""));
// Conversations an agent ran in a scratch folder (its helpers, a sleep): nobody comes back to those.
const scratch = (cwd) => /^\/(private\/)?(tmp|var\/folders)\//.test(cwd);

// One conversation on one computer; `machine` is null here.
export const keyOfRow = (r) => `${r.machine ?? ""}:${r.id}`;

// The words to ask computer `on` for: one that is in its own name is already true there. null: its name says it all.
export function wordsFor(on, query) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter((w) => w && !(on ?? "").toLowerCase().includes(w));
  return words.length ? words.join(" ") : null;
}

export const wasCut = (stdout) => /^\{"cut": true\}$/m.test(String(stdout ?? ""));

// Titles and folders among the newest first, then what the search found, in the order it came, so no row moves under you.
export function found(rows, query, home, hits) {
  const named = matching(rows, query, home), have = new Set(named.map(keyOfRow));
  return [...named, ...new Map(hits.filter((r) => !have.has(keyOfRow(r))).map((r) => [keyOfRow(r), r])).values()];
}

// The script's lines, as rows; a line that is not one is skipped.
export function parseSessions(stdout, machine = null) {
  return String(stdout ?? "").split("\n").flatMap((line) => {
    try {
      const r = JSON.parse(line);
      return isId(r.id) && typeof r.cwd === "string" && !scratch(r.cwd) ? [{ id: r.id, cwd: r.cwd, title: r.title || null, prompt: r.prompt ? String(r.prompt).replace(/\s+/g, " ").trim() : null, at: Number(r.at) || 0, ...(r.said ? { said: String(r.said) } : {}), ...(machine ? { machine } : {}) }] : [];
    } catch { return []; }
  });
}

// ~ for the home folder, so the folder reads short.
export const shortPath = (path, home) => (home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path);

// Every word typed must be in the title, the first message or the folder.
export function matching(rows, query, home) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const text = `${r.title ?? ""} ${r.prompt ?? ""} ${shortPath(r.cwd, home)} ${r.machine ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function ago(at, now) {
  const m = Math.max(0, Math.floor((now - at) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

// A shell word, for sh -c.
const quote = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;

// Where a resumed conversation goes: beside the pane you are in when the shown space is on its computer,
// else a new space there at its folder. Claude Code finds a conversation by its folder, so it starts there.
export function resumeCommand(row, space) {
  const argv = ["sh", "-c", `cd ${quote(row.cwd)} && exec claude --resume ${row.id}`];
  if (space && (space.machine || null) === (row.machine ?? null)) return { name: "pane.split", args: { direction: "right", argv } };
  return { name: "space.new", args: { folder: row.cwd, machine: row.machine ?? "", argv: ["claude", "--resume", row.id] } };
}
