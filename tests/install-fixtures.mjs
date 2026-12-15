// What every key-merge test of the installer ends on.
import assert from "node:assert/strict";
import { mergeKeys } from "../scripts/install.mjs";

// Merging the merged keys with what ships again adds nothing: a second install changes no key.
export const assertSecondInstallAddsNothing = (keys, shipped) => assert.deepEqual(mergeKeys(keys, shipped).added, [], "a second install adds nothing");
