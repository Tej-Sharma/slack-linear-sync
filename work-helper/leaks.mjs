/** Looks through what goes public for things that must not: keys, private words, source code maps. */
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

/** The edges keep out chance hits inside the long lines of a built file. */
const KEYS = [
  /(?<!\w)xox[a-z]-[\w-]{10,}/,
  /(?<!\w)lin_(?:api|oauth)_\w{10,}/,
  /(?<!\w)gh[a-z]_[A-Za-z0-9]{30,}/,
  /(?<!\w)github_pat_\w{20,}/,
  /(?<!\w)sk-(?:ant|proj)-[\w-]{20,}/,
  /(?<!\w)csk_\w{16,}/,
  /(?<![\w+/])AKIA[0-9A-Z]{16}(?![\w+/])/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[\w+/]{20,}/,
];

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Returns lines like `assets/a.js: a key`. A private word itself is named, a key never is. */
export async function findLeaks(folder, words) {
  const wordPattern = new RegExp(
    `(?<![a-z0-9])(?:${words.map(escape).join("|")})(?![a-z0-9])`,
    "i",
  );
  const entries = await NodeFSP.readdir(folder, { recursive: true, withFileTypes: true });
  const found = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = NodePath.join(entry.parentPath, entry.name);
        const name = NodePath.relative(folder, path);
        const text = await NodeFSP.readFile(path, "latin1");
        const word = words.length > 0 && wordPattern.exec(text)?.[0];
        return [
          name.endsWith(".map") && `${name}: a source code map`,
          KEYS.some((key) => key.test(text)) && `${name}: a key`,
          word && `${name}: the private word "${word}"`,
        ].filter(Boolean);
      }),
  );
  return found.flat();
}
