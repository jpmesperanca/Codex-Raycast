import { Action, ActionPanel, Detail, Form, showToast, Toast, useNavigation } from "@raycast/api";
import { useEffect, useState } from "react";

import { loadAvailableModels } from "../models";
import type { ModelsState } from "../models";
import { AnswerDetail } from "./AnswerDetail";

type AskFormValues = {
  question: string;
  model: string;
};

export default function AskForm() {
  const { push } = useNavigation();
  const [modelsState, setModelsState] = useState<ModelsState>({ defaultModel: null, models: [] });
  const [isLoadingModels, setIsLoadingModels] = useState(true);

  useEffect(() => {
    let isCancelled = false;

    async function loadModels() {
      try {
        const nextModelsState = await loadAvailableModels();
        if (!isCancelled) {
          setModelsState(nextModelsState);
        }
      } finally {
        if (!isCancelled) {
          setIsLoadingModels(false);
        }
      }
    }

    void loadModels();

    return () => {
      isCancelled = true;
    };
  }, []);

  async function handleSubmit(values: AskFormValues) {
    const question = values.question.trim();
    const model = values.model.trim();

    if (!question) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Question required",
        message: "Enter a question before submitting.",
      });
      return;
    }

    if (!model) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Model required",
        message: "Choose a model before submitting.",
      });
      return;
    }

    push(<AnswerDetail question={question} model={model} />);
  }

  const selectedModel = modelsState.defaultModel ?? modelsState.models[0]?.slug ?? "";

  if (isLoadingModels && !selectedModel) {
    return <Detail isLoading markdown="# Loading models" navigationTitle="Ask ChatGPT" />;
  }

  if (!selectedModel) {
    return (
      <Detail
        markdown="# No models found\n\nRun `codex` in Terminal once to refresh the available model cache, then try again."
        navigationTitle="Ask ChatGPT"
      />
    );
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
      <Form.Dropdown id="model" title="Model" defaultValue={selectedModel}>
        {modelsState.models.map((model) => (
          <Form.Dropdown.Item key={model.slug} value={model.slug} title={model.title} />
        ))}
      </Form.Dropdown>
      <Form.TextArea id="question" title="Question" placeholder="Ask anything" />
    </Form>
  );
}
