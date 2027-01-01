# Tasks (`fleet-panel`)

Part of the Fleet recipe ([RECIPE.md](RECIPE.md)): where the Tasks panel's
steps come from, kept in its own file so RECIPE.md stays under the 64 KB the
herdr.dev gallery reads.

Tasks (`tasks.js`, `todo.js`) is the `todos` table of the fleet.db on the computer that holds each
project (another computer's through `hc`, as the sidebar reads it): the project you are in, then every project
with a to-do, reread every 4 seconds while shown.

While shown, Tasks fills it from the plan each agent's own program keeps: `fleet-panel/fleet-todo plans` (`sh`, `ps`,
`find`, `tail`, `grep`, `sqlite3`, `git`) reads, on the computer the agent runs on, Claude Code's `~/.claude/sessions/<pid>.json`
and `~/.claude/tasks/<session>/`, the last `update_plan` in the last 2 MB of Codex's newest rollout for the agent's folder, and
the `todo` calls in the last 2 MB of Pi's newest session for it; `todo-plans.js` turns that into rows, and an empty list keeps
the rows. Settings, Pieces, Show agents' plans in Tasks runs its install and uninstall: install adds `CLAUDE_CODE_ENABLE_TODO_TOOLS`
to `env` in `~/.claude/settings.json`, Pi's `examples/extensions/todo.ts` to `extensions` in `~/.pi/agent/settings.json` and a
marked `[tools.update_plan]` table to `~/.codex/config.toml`, listing what it added in `data/fleet/plan-tools`; uninstall removes
exactly that. Uninstall and the tab bar's first start remove the rule an older fleet wrote to `~/.claude/rules/fleet-todo.md`,
`~/.pi/agent/APPEND_SYSTEM.md` and `~/.codex/config.toml`, and that start turns plans on where the rule was on.
The agent verbs (add, list, start, done) still write steps for an agent that calls them.
