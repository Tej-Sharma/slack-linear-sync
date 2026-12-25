/**
 * The source people see: T3 Code's own public history, with one commit of ours on top for each
 * build. It is made from the files alone, so the history of this repository never goes out.
 */
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

export const BRANCH = "slack-linear-sync";
const README = "work-helper/README.md";
/** T3's logos, and its rules and robots for its own project. Ours are in our README. */
const LEFT_OUT = [".github", "assets", "CONTRIBUTING.md", "SECURITY.md", "README.md"];
const WHO = { NAME: "Tej-Sharma", EMAIL: "63019435+Tej-Sharma@users.noreply.github.com" };
const T3_CODE = "https://github.com/pingdotgg/t3code";

/**
 * `run(command, args, options)` runs git in this repository. Returns T3 Code's commit for `version`,
 * the tree that goes public, and `changed`: every file in it that T3 Code did not publish itself.
 */
export function publicTree({ run, version, folder, from = T3_CODE }) {
  run("git", ["fetch", "--quiet", "--depth=1", "--no-tags", from, `refs/tags/v${version}`]);
  const t3 = run("git", ["rev-parse", "FETCH_HEAD^{commit}"]);
  const [start] = run("git", ["rev-list", "--max-parents=0", "HEAD"]).split("\n");
  if (run("git", ["rev-parse", `${t3}^{tree}`]) !== run("git", ["rev-parse", `${start}^{tree}`]))
    throw new Error(`the first commit is not T3 Code v${version} as T3 published it`);

  const env = { ...process.env, GIT_INDEX_FILE: NodePath.join(folder, "public-index") };
  const inIndex = (...args) => run("git", args, { env });
  const readme = run("git", ["rev-parse", `HEAD:${README}`]);
  inIndex("read-tree", "HEAD");
  inIndex("rm", "-r", "-f", "--quiet", "--cached", ...LEFT_OUT, README);
  inIndex("update-index", "--add", "--cacheinfo", `100644,${readme},README.md`);
  const tree = inIndex("write-tree");
  const changed = run("git", ["diff", "--name-only", "--diff-filter=d", t3, tree]).split("\n");
  return { t3, tree, changed };
}

/** Puts those files in `folder`, to look through them. */
export async function writeFiles({ run, tree, files, folder }) {
  await NodeFSP.mkdir(folder, { recursive: true });
  const archive = `${folder}.tar`;
  run("git", ["archive", `--output=${archive}`, tree, "--", ...files]);
  run("/usr/bin/tar", ["-xf", archive, "-C", folder]);
  await NodeFSP.rm(archive);
}

/**
 * Makes the commit for the build `tag`. `published` are the builds that are out, and `remote` is the
 * public repository, or null when there is nothing in it to build on yet.
 */
export function publicCommit({ run, t3, tree, tag, remote, published }) {
  const parents = [t3];
  if (remote !== null) {
    run("git", ["fetch", "--quiet", "--depth=1", "--no-tags", remote, BRANCH]);
    const last = run("git", ["rev-parse", "FETCH_HEAD"]);
    const subject = run("git", ["log", "-1", "--format=%s", last]);
    // A change merged on GitHub would be gone after this commit.
    if (!published.includes(subject))
      throw new Error(`"${subject}" was added on GitHub. Bring it into this repository first.`);
    if (subject.startsWith(tag.slice(0, tag.lastIndexOf("-") + 1))) parents.pop();
    parents.unshift(last);
  }
  const env = { ...process.env, TZ: "UTC" };
  for (const role of ["AUTHOR", "COMMITTER"])
    for (const [key, value] of Object.entries(WHO)) env[`GIT_${role}_${key}`] = value;
  const args = ["commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-m", tag];
  return run("git", args, { env });
}
