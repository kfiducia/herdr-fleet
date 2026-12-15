import { readFileSync } from "node:fs";
import { ROOT_URL as ROOT, generated } from "./cli.mjs";
import { shippedLinuxKeymap } from "../fleet/mods/fleet-panel/platform-linux-keys.js";

const text = `${JSON.stringify(shippedLinuxKeymap(JSON.parse(readFileSync(new URL("fleet/keys.json", ROOT), "utf8"))), null, 2)}\n`;
generated("fleet/keys.linux.json", text, { from: "fleet/keys.json", script: "build:linux-keys" });
