import { Action, ActionPanel, Detail, useNavigation } from "@raycast/api";
import { useEffect, useState } from "react";

import { askQuestion, formatCodexError } from "../codex";
import type { Model } from "../models";

type AnswerDetailProps = {
  question: string;
  model: Model;
};

export function AnswerDetail({ question, model }: AnswerDetailProps) {
  const { pop } = useNavigation();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isCancelled = false;

    async function loadAnswer() {
      try {
        const nextAnswer = await askQuestion(question, model);
        if (!isCancelled) {
          setAnswer(nextAnswer);
        }
      } catch (error) {
        if (!isCancelled) {
          setError(formatCodexError(error));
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
  }, [model, question]);

  return (
    <Detail
      isLoading={isLoading}
      markdown={buildMarkdown(question, model, answer, error)}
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

function buildMarkdown(question: string, model: Model, answer: string, error: string | null) {
  if (error) {
    return `# Unable to answer\n\n## Model\n\n${model}\n\n## Question\n\n${question}\n\n## Error\n\n${error}`;
  }

  if (!answer) {
    return `# Thinking\n\n## Model\n\n${model}\n\n## Question\n\n${question}`;
  }

  return `# Answer\n\n## Model\n\n${model}\n\n## Question\n\n${question}\n\n## Response\n\n${answer}`;
}
