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
      diagnostics?: string;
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
          diagnostics: readiness.diagnostics,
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
    return buildNotInstalledMarkdown(viewState.message, viewState.diagnostics);
  }

  if (viewState.reason === "not-logged-in") {
    return buildNotLoggedInMarkdown(viewState.message, viewState.diagnostics);
  }

  return buildUnavailableMarkdown(viewState.message, viewState.diagnostics);
}

function buildReadyMarkdown() {
  return "# Ask Codex";
}

function buildNotInstalledMarkdown(message: string, diagnostics?: string) {
  if (process.platform === "win32") {
    return `# Codex setup required

${message}

## What to do

### Install with npm

\`\`\`powershell
npm install -g @openai/codex
\`\`\`

##### After installing, reopen this command.${buildDiagnosticsMarkdown(diagnostics)}`;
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

##### After installing, reopen this command.${buildDiagnosticsMarkdown(diagnostics)}`;
}

function buildNotLoggedInMarkdown(message: string, diagnostics?: string) {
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
${buildDiagnosticsMarkdown(diagnostics)}`;
}

function buildUnavailableMarkdown(message: string, diagnostics?: string) {
  return `# Codex unavailable

${message}${buildDiagnosticsMarkdown(diagnostics)}`;
}

function buildDiagnosticsMarkdown(diagnostics?: string) {
  if (!diagnostics) {
    return "";
  }

  return `

## Diagnostics

\`\`\`text
${diagnostics}
\`\`\``;
}
