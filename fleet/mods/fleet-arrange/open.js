// The way into the arrangements dialog, from the tab bar and from the strip.
import { openOverlay } from "herdr";
import { DIALOG } from "./ui.js";

export const openArrange = () => openOverlay({ mod: "fleet-arrange", kind: "dialog", width: DIALOG.wide });
