/** The program people get, as one file: `slack-linear-sync.mjs [setup | window | remove]`. */
import { runHelper } from "./helper.mjs";
import { remove, setup, setupWindow } from "./setup.mjs";
import { update } from "./window.mjs";

const COMMANDS = {
  setup,
  /** The same answers as last time. */
  again: () => setup({ keep: true }),
  window: setupWindow,
  remove,
  // These two are for macOS, which starts them.
  update: async () => console.log(new Date().toISOString(), await update()),
  read: runHelper,
};

const name = process.argv[2] ?? "setup";
const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
try {
  if (command === null) throw new Error(`Use one of: setup, window, remove`);
  await command();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
// The sign-in page keeps this program open for a while; everything else is done by now.
if (name !== "read") process.exit();
