import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import type { Model } from "./models";

type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

type CodexCommand = {
  command: string;
  argsPrefix: string[];
  codexPath: string;
};

export type CodexReadiness =
  | {
      status: "ready";
      codexCommand: CodexCommand;
    }
  | {
      status: "blocked";
      reason: "not-installed" | "not-logged-in" | "unavailable";
      message: string;
    };

let cachedCodexCommand: CodexCommand | null = null;
let cachedReadyCodexCommand: CodexCommand | null = null;

export async function askQuestion(question: string, model: Model): Promise<string> {
  const codexCommand = await ensureCodexReady();

  const tempDir = await mkdtemp(join(tmpdir(), "raycast-codex-"));
  const outputPath = join(tempDir, "answer.md");

  try {
    const prompt = [
      "Answer the user's question directly.",
      "This command is for question answering only.",
      "Do not inspect local files and do not make changes to the environment.",
      "",
      question,
    ].join("\n");

    const result = await runCommand(codexCommand, [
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

async function runCommand(commandSpec: CodexCommand, args: string[]): Promise<CommandResult> {
  return await new Promise((resolve, reject) => {
    const child = spawn(commandSpec.command, [...commandSpec.argsPrefix, ...args], {
      cwd: homedir(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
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

async function resolveCodexCommand() {
  if (cachedCodexCommand) {
    return cachedCodexCommand;
  }

  if (process.platform === "win32") {
    const appData = process.env.APPDATA || join(process.env.USERPROFILE || homedir(), "AppData", "Roaming");
    if (appData) {
      const windowsCodexCommand = await resolveWindowsCodexCommand(appData);
      if (windowsCodexCommand) {
        cachedCodexCommand = windowsCodexCommand;
        return cachedCodexCommand;
      }
    }
  }

  cachedCodexCommand = {
    command: "codex",
    argsPrefix: [],
    codexPath: "codex",
  };

  return cachedCodexCommand;
}

async function ensureCodexReady() {
  const readiness = await getCodexReadiness();
  if (readiness.status !== "ready") {
    throw new Error(readiness.message);
  }

  return readiness.codexCommand;
}

export async function getCodexReadiness(): Promise<CodexReadiness> {
  if (cachedReadyCodexCommand) {
    return {
      status: "ready",
      codexCommand: cachedReadyCodexCommand,
    };
  }

  const codexCommand = await resolveCodexCommand();

  let loginResult: CommandResult;
  try {
    loginResult = await runCommand(codexCommand, ["login", "status"]);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") {
      return {
        status: "blocked",
        reason: "not-installed",
        message: buildNotInstalledMessage(),
      };
    }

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
      message: buildNotLoggedInMessage(),
    };
  }

  cachedReadyCodexCommand = codexCommand;

  return {
    status: "ready",
    codexCommand,
  };
}

export function formatCodexError(error: unknown) {
  if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") {
    return buildNotInstalledMessage();
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown error";
}

function buildNotInstalledMessage() {
  if (process.platform === "win32") {
    return "Codex CLI is not available. Install `@openai/codex` with npm and make sure it is installed under `%APPDATA%\\npm`.";
  }

  return "Codex CLI is not available. Install `codex` and try again.";
}

function buildNotLoggedInMessage() {
  return "Codex is not logged in. Run `codex login` in Terminal and try again.";
}

async function pathExists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function resolveWindowsCodexCommand(appData: string): Promise<CodexCommand | null> {
  const npmRoot = join(appData, "npm");
  const codexJsPath = join(npmRoot, "node_modules", "@openai", "codex", "bin", "codex.js");
  if (await pathExists(codexJsPath)) {
    return {
      command: process.execPath,
      argsPrefix: [codexJsPath],
      codexPath: codexJsPath,
    };
  }

  const codexPs1Path = join(npmRoot, "codex.ps1");
  if (await pathExists(codexPs1Path)) {
    return {
      command: "powershell.exe",
      argsPrefix: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", codexPs1Path],
      codexPath: codexPs1Path,
    };
  }

  return null;
}
