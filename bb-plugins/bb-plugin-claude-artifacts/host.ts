import { spawn } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract } from "./contract";
import { parseStream } from "./logic";

// The server gives the host call 120 seconds, so claude must stop before that.
const CLAUDE_TIMEOUT_MS = 100_000;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;

const SYSTEM_PROMPT = "You list the artifacts of the user. Use only the list_artifacts tool. Do not explain.";
const PROMPT = [
  'Call mcp__claude-artifacts__list_artifacts once with scope "all" and limit 500.',
  "If its result names a next page token or says that more remain, call it again for the next page until none remain.",
  "Then reply with only DONE.",
].join(" ");

const ARGS = [
  "-p",
  "--model",
  "haiku",
  "--output-format",
  "stream-json",
  "--verbose",
  "--no-session-persistence",
  // An empty setting source list keeps the user's plugins, skills and hooks out
  // of the child. Without it the run loads every tool and costs about 100 times more.
  "--setting-sources",
  "",
  "--disable-slash-commands",
  "--tools",
  "Artifact",
  "--allowedTools",
  "mcp__claude-artifacts__list_artifacts",
  "--system-prompt",
  SYSTEM_PROMPT,
  PROMPT,
];

/**
 * A short environment on purpose. A gateway's ANTHROPIC_BASE_URL, an API key,
 * or the CLAUDE_CODE_* variables of a parent Claude Code session make the child
 * skip the claude.ai login, and the artifact tools work only with that login.
 */
function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    CLAUDE_CODE_ARTIFACT: "1",
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    NO_COLOR: "1",
    TERM: "dumb",
  };
  for (const key of ["HOME", "USER", "LOGNAME", "PATH", "SHELL", "LANG", "TMPDIR"]) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

type Run = { stdout: string; stderr: string; exitCode: number | null };

function run(command: string, signal: AbortSignal): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ARGS, {
      cwd: tmpdir(),
      env: childEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      signal,
      timeout: CLAUDE_TIMEOUT_MS,
    });
    let stdout = "";
    let stderr = "";
    let bytes = 0;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_OUTPUT_BYTES) {
        child.kill("SIGTERM");
        return;
      }
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      if (stderr.length < 16_384) stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (exitCode) => resolve({ stdout, stderr, exitCode }));
  });
}

async function runClaude(signal: AbortSignal): Promise<Run> {
  try {
    return await run("claude", signal);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  try {
    return await run(join(homedir(), ".local", "bin", "claude"), signal);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("Claude Code (`claude`) is not on the PATH of this machine. Install it, then run `claude` and `/login` with your claude.ai account.");
    }
    throw cause;
  }
}

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    listArtifacts: async (_input, context) => {
      const startedAt = Date.now();
      const result = await runClaude(context.signal);
      const outcome = parseStream(result.stdout);
      if (outcome.error !== null) {
        const detail = [outcome.error, result.stderr.trim()].filter(Boolean).join(" ").slice(0, 600);
        if (/not logged in|\/login|claude\.ai login/i.test(detail)) {
          throw new Error(`Claude Code on this machine has no claude.ai login. Run \`claude\`, then \`/login\` with your claude.ai account. (${detail})`);
        }
        throw new Error(`Could not list the artifacts: ${detail || `claude stopped with exit code ${result.exitCode}.`}`);
      }
      return { artifacts: outcome.artifacts, costUsd: outcome.costUsd, durationMs: Date.now() - startedAt };
    },
  },
});
