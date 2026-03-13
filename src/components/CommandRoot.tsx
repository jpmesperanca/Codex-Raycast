import { Detail } from "@raycast/api";
import { useEffect, useState } from "react";

import { getCodexReadiness } from "../codex";
import AskForm from "./AskForm";

type ViewState =
  | {
      status: "checking";
    }
  | {
      status: "ready";
    }
  | {
      status: "blocked";
      reason: "not-installed" | "not-logged-in" | "unavailable";
      message: string;
    };

export default function CommandRoot() {
  const [viewState, setViewState] = useState<ViewState>({ status: "checking" });

  useEffect(() => {
    let isCancelled = false;

    async function loadReadiness() {
      try {
        const readiness = await getCodexReadiness();
        if (isCancelled) {
          return;
        }

        if (readiness.status === "ready") {
          setViewState({ status: "ready" });
          return;
        }

        setViewState({
          status: "blocked",
          reason: readiness.reason,
          message: readiness.message,
        });
      } catch (error) {
        if (!isCancelled) {
          setViewState({
            status: "blocked",
            reason: "unavailable",
            message: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }
    }

    void loadReadiness();

    return () => {
      isCancelled = true;
    };
  }, []);

  if (viewState.status === "ready") {
    return <AskForm />;
  }

  return (
    <Detail
      isLoading={viewState.status === "checking"}
      markdown={buildMarkdown(viewState)}
      navigationTitle="Ask Codex"
    />
  );
}

function buildMarkdown(viewState: ViewState) {
  if (viewState.status === "checking") {
    return "";
  }

  if (viewState.status === "ready") {
    return buildReadyMarkdown();
  }

  if (viewState.reason === "not-installed") {
    return buildNotInstalledMarkdown(viewState.message);
  }

  if (viewState.reason === "not-logged-in") {
    return buildNotLoggedInMarkdown(viewState.message);
  }

  return buildUnavailableMarkdown(viewState.message);
}

function buildReadyMarkdown() {
  return "# Ask Codex";
}

function buildNotInstalledMarkdown(message: string) {
  if (process.platform === "win32") {
    return `# Codex setup required

${message}

## What to do

### Install with npm

\`\`\`powershell
npm install -g @openai/codex
\`\`\`

### If Codex still is not found

The extension looks for:

\`\`\`text
%APPDATA%\\npm\\codex.ps1
\`\`\`

##### After installing, reopen this command.`;
  }

  return `# Codex setup required

${message}

## What to do

### Install with Homebrew

\`\`\`bash
brew install --cask codex
\`\`\`

### Or install with npm

\`\`\`bash
npm install -g @openai/codex
\`\`\`

##### After installing, reopen this command.`;
}

function buildNotLoggedInMarkdown(message: string) {
  if (process.platform === "win32") {
    return `# Codex login required

${message}

## What to do

Sign in through the local Codex PowerShell script, then return here.

### Run in PowerShell

##### Login using

\`\`\`powershell
& "$env:APPDATA\\npm\\codex.ps1" login
\`\`\`

##### Check login status

\`\`\`powershell
& "$env:APPDATA\\npm\\codex.ps1" login status
\`\`\`
`;
  }

  return `# Codex login required

${message}

## What to do

Sign in through the local \`codex\` CLI, then return here.

### Run in Terminal

##### Login using

\`\`\`bash
codex login
\`\`\`

##### Check login status

\`\`\`bash
codex login status
\`\`\`
`;
}

function buildUnavailableMarkdown(message: string) {
  return `# Codex unavailable

${message}`;
}
