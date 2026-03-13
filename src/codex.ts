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
      diagnostics?: string;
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
  const windowsDiagnostics =
    process.platform === "win32" ? await collectWindowsCodexDiagnostics(codexCommand.command) : undefined;

  let loginResult: CommandResult;
  try {
    loginResult = await runCommand(codexCommand, ["login", "status"]);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") {
      logWindowsDiagnostics("not-installed", windowsDiagnostics);
      return {
        status: "blocked",
        reason: "not-installed",
        message: buildNotInstalledMessage(),
        diagnostics: windowsDiagnostics,
      };
    }

    logWindowsDiagnostics("unavailable", windowsDiagnostics, error);
    return {
      status: "blocked",
      reason: "unavailable",
      message: formatCodexError(error),
      diagnostics: windowsDiagnostics,
    };
  }

  const loginOutput = `${loginResult.stdout}\n${loginResult.stderr}`;
  if (loginResult.code !== 0 || !/logged in/i.test(loginOutput)) {
    logWindowsDiagnostics("not-logged-in", windowsDiagnostics);
    return {
      status: "blocked",
      reason: "not-logged-in",
      message: buildNotLoggedInMessage(),
      diagnostics: windowsDiagnostics,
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

async function collectWindowsCodexDiagnostics(command: string) {
  const envPath = process.env.Path ?? process.env.PATH ?? "";
  const pathEntries = envPath.split(";").filter(Boolean);
  const appData = process.env.APPDATA ?? "";
  const npmRoot = appData ? join(appData, "npm") : "";
  const codexCmdPath = npmRoot ? join(npmRoot, "codex.cmd") : "";
  const codexPs1Path = npmRoot ? join(npmRoot, "codex.ps1") : "";
  const codexJsPath = npmRoot ? join(npmRoot, "node_modules", "@openai", "codex", "bin", "codex.js") : "";
  const fallbackCommand = appData ? await resolveWindowsCodexCommand(appData) : null;
  const whereCommand = process.env.SystemRoot ? join(process.env.SystemRoot, "System32", "where.exe") : "where.exe";
  const whereResult = await inspectCommand(whereCommand, ["codex"]);

  const lines = [
    `spawn target: ${command}`,
    `APPDATA: ${appData || "<missing>"}`,
    `PATH entries: ${pathEntries.length}`,
    `PATH contains %APPDATA%\\npm: ${npmRoot ? String(pathEntries.includes(npmRoot)) : "false"}`,
    `codex.cmd exists: ${codexCmdPath ? String(await pathExists(codexCmdPath)) : "false"}`,
    `codex.ps1 exists: ${codexPs1Path ? String(await pathExists(codexPs1Path)) : "false"}`,
    `codex.js exists: ${codexJsPath ? String(await pathExists(codexJsPath)) : "false"}`,
    `fallback command: ${fallbackCommand ? fallbackCommand.codexPath : "<none>"}`,
    `where codex: ${formatInspection(whereResult)}`,
  ];

  return lines.join("\n");
}

async function inspectCommand(command: string, args: string[]) {
  try {
    const result = await runCommand(
      {
        command,
        argsPrefix: [],
        codexPath: command,
      },
      args,
    );

    return {
      code: result.code,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  } catch (error) {
    return {
      error: formatCodexError(error),
    };
  }
}

function formatInspection(result: { code: number; stdout: string; stderr: string } | { error: string }) {
  if ("error" in result) {
    return `error (${result.error})`;
  }

  if (result.code !== 0) {
    return `exit ${result.code}${result.stderr ? ` (${result.stderr})` : ""}`;
  }

  return result.stdout || "<no output>";
}

function logWindowsDiagnostics(
  reason: "not-installed" | "not-logged-in" | "unavailable",
  diagnostics?: string,
  error?: unknown,
) {
  if (process.platform !== "win32") {
    return;
  }

  const lines = [`[codex-raycast] readiness=${reason}`];
  if (error instanceof Error) {
    lines.push(`[codex-raycast] error=${error.message}`);
  }
  if (diagnostics) {
    lines.push(`[codex-raycast] diagnostics\n${diagnostics}`);
  }

  console.log(lines.join("\n"));
}
