import { Action, ActionPanel, Detail, Form, showToast, Toast, useNavigation } from "@raycast/api";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { useEffect, useState } from "react";

type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

type AskFormValues = {
  question: string;
};

let cachedCodexPath: string | null = null;

export default function Command() {
  const { push } = useNavigation();

  async function handleSubmit(values: AskFormValues) {
    const question = values.question.trim();

    if (!question) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Question required",
        message: "Enter a question before submitting.",
      });
      return;
    }

    push(<AnswerDetail question={question} />);
  }

  return (
    <Form
      enableDrafts
      navigationTitle="Ask ChatGPT"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Ask" onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextArea id="question" title="Question" placeholder="Ask anything" />
    </Form>
  );
}

function AnswerDetail({ question }: { question: string }) {
  const { pop } = useNavigation();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isCancelled = false;

    async function loadAnswer() {
      try {
        const nextAnswer = await askQuestion(question);
        if (!isCancelled) {
          setAnswer(nextAnswer);
        }
      } catch (error) {
        if (!isCancelled) {
          setError(formatError(error));
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadAnswer();

    return () => {
      isCancelled = true;
    };
  }, [question]);

  return (
    <Detail
      isLoading={isLoading}
      markdown={buildMarkdown(question, answer, error)}
      navigationTitle="Answer"
      actions={
        <ActionPanel>
          {answer ? <Action.CopyToClipboard content={answer} title="Copy Answer" /> : null}
          <Action.CopyToClipboard content={question} title="Copy Question" />
          <Action title="Ask Another Question" onAction={pop} />
        </ActionPanel>
      }
    />
  );
}

async function askQuestion(question: string): Promise<string> {
  const codexPath = await ensureCodexReady();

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

    const result = await runCommand(codexPath, [
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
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

async function ensureCodexReady() {
  const codexPath = await resolveCodexPath();

  const versionResult = await runCommand(codexPath, ["--version"]);
  if (versionResult.code !== 0) {
    throw new Error("Codex CLI is not available. Install `codex` and try again.");
  }

  const loginResult = await runCommand(codexPath, ["login", "status"]);
  const loginOutput = `${loginResult.stdout}\n${loginResult.stderr}`;
  if (loginResult.code !== 0 || !/logged in/i.test(loginOutput)) {
    throw new Error("Codex is not logged in. Run `codex login` in Terminal and try again.");
  }

  return codexPath;
}

async function resolveCodexPath() {
  if (cachedCodexPath) {
    return cachedCodexPath;
  }

  const shellPath = process.env.SHELL || "/bin/zsh";
  const lookupResult = await runCommand(shellPath, ["-lc", "command -v codex"]);
  const resolvedPath = lookupResult.stdout.split("\n").map((line) => line.trim()).find(Boolean);

  if (lookupResult.code === 0 && resolvedPath) {
    cachedCodexPath = resolvedPath;
    return cachedCodexPath;
  }

  cachedCodexPath = "codex";
  return cachedCodexPath;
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

function buildMarkdown(question: string, answer: string, error: string | null) {
  if (error) {
    return `# Unable to answer\n\n## Question\n\n${question}\n\n## Error\n\n${error}`;
  }

  if (!answer) {
    return `# Thinking\n\n${question}`;
  }

  return `# Answer\n\n## Question\n\n${question}\n\n## Response\n\n${answer}`;
}

function formatError(error: unknown) {
  if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") {
    return "Codex CLI is not installed or is not on your PATH. Install it and run `codex login` first.";
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown error";
}
