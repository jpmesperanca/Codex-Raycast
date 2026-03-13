import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";

import type { Model } from "./models";

type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type CodexReadiness =
  | {
      status: "ready";
      codexPath: string;
    }
  | {
      status: "blocked";
      reason: "not-installed" | "not-logged-in" | "unavailable";
      message: string;
    };

let cachedCodexPath: string | null = null;

export async function askQuestion(question: string, model: Model): Promise<string> {
  const codexPath = await ensureCodexReady();

  const tempDir = await mkdtemp(`${tmpdir()}/raycast-codex-`);
  const outputPath = `${tempDir}/answer.md`;

  try {
    const prompt = [
      "Answer the user's question directly.",
      "This command is for question answering only.",
      "Do not inspect local files and do not make changes to the environment.",
      "",
      question,
    ].join("\n");

    const result = await runCommand(codexPath, [
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
      "--model",
      model,
      "--ephemeral",
      "--color",
      "never",
      "-o",
      outputPath,
      prompt,
    ]);

    if (result.code !== 0) {
      throw new Error(result.stderr || result.stdout || "Codex exited with a non-zero status.");
    }

    const answer = (await readFile(outputPath, "utf8")).trim();
    if (!answer) {
      throw new Error("Codex returned an empty answer.");
    }

    return answer;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function runCommand(command: string, args: string[]): Promise<CommandResult> {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: homedir(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      reject(error);
    });

    child.on("close", (code) => {
      resolve({
        code: code ?? 1,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
      });
    });
  });
}

async function resolveCodexPath() {
  if (cachedCodexPath) {
    return cachedCodexPath;
  }

  const shellPath = process.env.SHELL || "/bin/zsh";
  const lookupResult = await runCommand(shellPath, ["-lc", "command -v codex"]);
  const resolvedPath = lookupResult.stdout
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

  if (lookupResult.code === 0 && resolvedPath) {
    cachedCodexPath = resolvedPath;
    return cachedCodexPath;
  }

  cachedCodexPath = "codex";
  return cachedCodexPath;
}

async function ensureCodexReady() {
  const readiness = await getCodexReadiness();
  if (readiness.status !== "ready") {
    throw new Error(readiness.message);
  }

  return readiness.codexPath;
}

export async function getCodexReadiness(): Promise<CodexReadiness> {
  const codexPath = await resolveCodexPath();

  let versionResult: CommandResult;
  try {
    versionResult = await runCommand(codexPath, ["--version"]);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") {
      return {
        status: "blocked",
        reason: "not-installed",
        message: "Codex CLI is not available. Install `codex` and try again.",
      };
    }

    return {
      status: "blocked",
      reason: "unavailable",
      message: formatCodexError(error),
    };
  }

  if (versionResult.code !== 0) {
    return {
      status: "blocked",
      reason: "not-installed",
      message: "Codex CLI is not available. Install `codex` and try again.",
    };
  }

  let loginResult: CommandResult;
  try {
    loginResult = await runCommand(codexPath, ["login", "status"]);
  } catch (error) {
    return {
      status: "blocked",
      reason: "unavailable",
      message: formatCodexError(error),
    };
  }

  const loginOutput = `${loginResult.stdout}\n${loginResult.stderr}`;
  if (loginResult.code !== 0 || !/logged in/i.test(loginOutput)) {
    return {
      status: "blocked",
      reason: "not-logged-in",
      message: "Codex is not logged in. Run `codex login` in Terminal and try again.",
    };
  }

  return {
    status: "ready",
    codexPath,
  };
}

export function formatCodexError(error: unknown) {
  if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") {
    return "Codex CLI is not installed or is not on your PATH. Install it and run `codex login` first.";
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown error";
}
