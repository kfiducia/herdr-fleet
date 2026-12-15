import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./helpers.mjs";

const spacesKit = () => load("fleet-spaces/agents.js", ["agentLabel", "terminalName", "folderWord"]);
const tabsKit = () => load("fleet-tabs/tab-bar-model.js", ["tabLabels"]);

test("a terminal that isn't an agent is named by what runs in it and where", async () => {
  const { agentLabel, terminalName } = await spacesKit();
  const zsh = { program: { name: "zsh", shell: true } };
  assert.equal(agentLabel({ ...zsh, address: "m2air/t2b", cwd: "/Users/kfiducia", title: "" }), "zsh · ~");
  assert.equal(agentLabel({ ...zsh, address: "studio/t1d", cwd: "/Users/kfiducia/github", title: "" }), "zsh · github");
  // The pane knows nothing (a remote pane with no program name or folder): the core's record still names it.
  assert.equal(agentLabel({ address: "m2air/t2b", program: { name: "" }, title: "", argv: ["/bin/zsh", "-l"], coreCwd: "/Users/kfiducia" }), "zsh · ~");
  // While a command runs in front, it names the row.
  assert.equal(terminalName({ ...zsh, cwd: "/Users/kfiducia/github/herdr-fleet", fg: { name: "npm", argv: ["npm", "test"], cwd: "/Users/kfiducia/github/herdr-fleet" } }), "npm test · herdr-fleet");
  assert.equal(terminalName({ ...zsh, cwd: "/tmp", fg: { name: "zsh", argv: ["-zsh"] } }), "zsh · tmp", "the shell in front is just the shell");
});

test("names you gave, agents and titles that say something keep winning", async () => {
  const { agentLabel } = await spacesKit();
  assert.equal(agentLabel({ name: "build box", program: { name: "zsh", shell: true }, cwd: "/tmp" }), "build box");
  assert.equal(agentLabel({ program: { name: "Claude", agent: true }, status: "working", cwd: "/tmp", tab_name: "2" }), "Claude", "an agent is not renamed by its folder");
  assert.equal(agentLabel({ address: "t9", program: {}, title: "" }), "t9", "with nothing at all, the address is still the last resort");
});

test("a folder's word: its name, ~ at home", async () => {
  const { folderWord } = await spacesKit();
  assert.deepEqual(["/Users/kfiducia", "/home/kyle/", "/Users/kfiducia/github/herdr-fleet/", "", null].map(folderWord), ["~", "~", "herdr-fleet", null, null]);
});

test("two unnamed tabs that would read the same each add their folder; a lone or named one stays", async () => {
  const { tabLabels } = await tabsKit();
  const tabs = [{ id: "a", name: "1", named: false }, { id: "b", name: "2", named: false }, { id: "c", name: "3", named: false }, { id: "d", name: "build", named: true }];
  const ps = [
    { tab: "a", program: { name: "zsh" }, cwd: "/Users/kfiducia" },
    { tab: "b", program: { name: "zsh" }, cwd: "/Users/kfiducia/github" },
    { tab: "c", program: { name: "Claude Code", agent: true }, cwd: "/Users/kfiducia" },
    { tab: "d", program: { name: "zsh" }, cwd: "/tmp" },
  ];
  const labels = tabLabels(tabs, ps);
  assert.deepEqual(["a", "b", "c", "d"].map((id) => labels.get(id)), ["zsh · ~", "zsh · github", "Claude Code", "build"]);
});

test("a title of dots or the terminal's own address is no title", async () => {
  const { agentLabel } = await spacesKit();
  const { tabLabels } = await tabsKit();
  assert.equal(agentLabel({ address: "m2air/t2h", program: { name: "" }, title: "m2air/t2h", coreCwd: "/Users/kfiducia", argv: ["/bin/zsh"] }), "zsh · ~");
  assert.equal(agentLabel({ address: "m2air/t2h", program: { name: "zsh", shell: true }, title: ".", cwd: "/Users/kfiducia/github" }), "zsh · github");
  const labels = tabLabels([{ id: "a", name: "2", named: false }], [{ tab: "a", program: { name: "" }, title: ".", terminal: "m2air/t2h" }]);
  assert.equal(labels.get("a"), "t2h", "never just a dot");
});

test("review cases: a non-shell program isn't named by the shell that started it; Windows homes are ~; odd argv never throws; a named tab keeps naming its program", async () => {
  const { agentLabel, terminalName, folderWord } = await spacesKit();
  assert.equal(terminalName({ program: { name: "Neovim", shell: false }, argv: ["/bin/zsh", "-l"], cwd: "/Users/k/github/x" }), "Neovim \u00b7 x");
  assert.deepEqual(["C:\\Users\\kyle", "C:/Users/kyle/", "C:\\Users\\kyle\\code"].map(folderWord), ["~", "~", "code"]);
  assert.equal(terminalName({ program: { name: "zsh", shell: true }, cwd: "/tmp", fg: { name: "npm", argv: "npm test" } }), "npm \u00b7 tmp");
  assert.equal(agentLabel({ address: "t5", program: { name: "htop" }, title: "", tab_name: "monitoring", cwd: "/Users/k" }), "monitoring");
});
