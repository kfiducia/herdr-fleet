// Fleet's confirm dialog: what ⌘W and ⌘⇧W open before they end anything. Herdr's own `confirm` shows only
// "Esc"; this one puts the key on each answer (↩ on the action, Esc on Cancel), in Fleet's dialog.
// Props: { title, detail, primary, command: { name, args } }.
import { View } from "gpui-kit";
import { props, run, closeOverlay, theme } from "herdr";
import { tokens } from "./ui.js";
import { dialog } from "./ui-dialog.js";
import { glyphs } from "./ui-tooltip.js";

export default class Confirm extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  yes() {
    const p = props() ?? {};
    closeOverlay(p.overlay);
    if (p.command?.name) run(p.command.name, p.command.args ?? {});
  }

  no() { closeOverlay(props()?.overlay); }

  render() {
    const p = props() ?? {};
    const c = tokens(theme());
    return dialog("confirm", c, {
      title: p.title ?? "Are you sure?",
      notes: p.detail ? [{ text: p.detail, tone: "muted" }] : [],
      primary: p.primary ?? "Confirm", primaryHint: glyphs("enter"),
      secondary: "Cancel", secondaryHint: glyphs("escape"),
      onPrimary: () => this.yes(), onCancel: () => this.no(), focusHandle: this.handle,
      onKey: (e, cx) => { if (e.key === "enter") { cx.stop_propagation(); this.yes(); } },
    });
  }
}
