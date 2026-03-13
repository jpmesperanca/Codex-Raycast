export type ModelOption = {
  slug: string;
  title: string;
};

export type ModelsState = {
  defaultModel: string | null;
  models: ModelOption[];
};

const AVAILABLE_MODELS: ModelOption[] = [
  {
    slug: "gpt-5.4",
    title: "GPT 5.4",
  },
  {
    slug: "gpt-5.1-codex-mini",
    title: "GPT 5.1 Codex Mini",
  },
];

export async function loadAvailableModels(): Promise<ModelsState> {
  return {
    defaultModel: AVAILABLE_MODELS[0]?.slug ?? null,
    models: AVAILABLE_MODELS,
  };
}
