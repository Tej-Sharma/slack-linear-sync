/**
 * Asks an agent on this Mac to sort reports, with the user's own sign-in: Claude, or Codex when
 * Claude is missing or fails. Words in a report cannot make it act: Claude gets no tools, and
 * Codex can change nothing and reach nothing.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const MODEL = "claude-haiku-5-5";

/** The start says what is wrong and the end says if it was solved, so a long one keeps both. */
export const shortened = (text) =>
  text.length <= 4_000 ? text : `${text.slice(0, 2_800)}\n[...]\n${text.slice(-1_200)}`;

/** Runs a command and returns what it printed. */
function runAgent(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = NodeChildProcess.execFile(
      command,
      args,
      { cwd: NodeOS.tmpdir(), timeout: 90_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function askClaude(rules, schema, input) {
  const answer = await runAgent(
    "claude",
    [
      "--print",
      "--restricted",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-session-persistence",
      "--setting-sources",
      "",
      "--tools",
      "",
      "--model",
      MODEL,
      "--system-prompt",
      rules,
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(schema),
    ],
    input,
  );
  return JSON.parse(answer).structured_output;
}

/** Without a model name: which ones work depends on the user's plan. */
async function askCodex(rules, schema, input) {
  const folder = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "work-urgency-"));
  const [schemaFile, answerFile] = ["schema.json", "answer.json"].map((name) =>
    NodePath.join(folder, name),
  );
  try {
    await NodeFSP.writeFile(schemaFile, JSON.stringify(schema));
    await runAgent(
      "codex",
      [
        "exec",
        "--ephemeral",
        "--skip-git-repo-check",
        "--ignore-user-config",
        "--ignore-rules",
        "--sandbox=read-only",
        '--config=model_reasoning_effort="low"',
        `--output-schema=${schemaFile}`,
        `--output-last-message=${answerFile}`,
        "-",
      ],
      `${rules}\n\nThe reports:\n${input}`,
    );
    return JSON.parse(await NodeFSP.readFile(answerFile, "utf8"));
  } finally {
    await NodeFSP.rm(folder, { recursive: true });
  }
}

/** The commands this can use. */
export const AGENTS = ["claude", "codex"];

/** The answer of the first agent that gives one, in the form of `schema`. */
export async function askAgents(rules, schema, input) {
  for (const ask of [askClaude, askCodex]) {
    // The error repeats the whole command, so it stays out of the log.
    const answer = await ask(rules, schema, input).catch(() => null);
    if (Array.isArray(answer?.reports)) return answer;
  }
  throw new Error("no agent on this Mac answered");
}
