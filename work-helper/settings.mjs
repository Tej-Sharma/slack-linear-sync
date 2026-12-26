/** Where things are kept on this Mac, and what the user chose in setup. */
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { readCredentials } from "constella/scripts/lib/credentials.mjs";

const { chmod, mkdir, readFile, rename, writeFile } = NodeFSP;
const { dirname, join } = NodePath;

export const HOME =
  process.env.WORK_HELPER_HOME ?? join(NodeOS.homedir(), ".config", "constella-work");
export const T3_HOME = process.env.WORK_HELPER_T3_HOME ?? join(NodeOS.homedir(), ".t3");
export const WINDOW = join(HOME, "window");
const KEYS = join(HOME, "keys.json");
const SETTINGS = join(HOME, "settings.json");
const CONSTELLA = "https://api.constella.app";

export const readJson = async (path, fallback) => {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
};

/** Readable by this user only, and never half written. */
export async function writePrivate(path, value) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(`${path}.new`, JSON.stringify(value), { mode: 0o600 });
  await chmod(`${path}.new`, 0o600);
  await rename(`${path}.new`, path);
}

/**
 * `sources`: which of slack, linear and github are read. `channels`: Slack channels where every
 * message counts. `urgency`: whether an agent on this Mac gives what comes in a priority.
 */
export async function readSettings() {
  const saved = await readJson(SETTINGS, {});
  return {
    sources: saved.sources ?? ["slack", "linear", "github"],
    channels: saved.channels ?? [],
    urgency: saved.urgency ?? true,
  };
}

export const saveSettings = (settings) => writePrivate(SETTINGS, settings);

/** The Constella key is the one its own sign-in saved, for the server it was made for. */
export async function readKeys() {
  const keys = await readJson(KEYS, {});
  const account = readCredentials();
  const constella =
    keys.constella === undefined
      ? account && { key: account.api_key, url: account.api_url, email: account.email }
      : { key: keys.constella, url: CONSTELLA, email: keys.email ?? "" };
  return { constella, linear: keys.linear ?? null };
}

export const saveLinearKey = async (linear) =>
  writePrivate(KEYS, { ...(await readJson(KEYS, {})), linear });
