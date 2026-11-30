import { getPref } from "../utils/prefs";

/**
 * Model selection is a first-class business concern: it resolves the model
 * configured for the chat endpoint and exposes optional presets. Presets are
 * suggestions only; custom model ids are accepted because OpenAI-compatible
 * providers expose different catalogues.
 */
export interface ModelPreset {
  id: string;
  label: string;
  provider: string;
}

export const MODEL_PRESETS: ModelPreset[] = [
  { id: "gpt-4o-mini", label: "GPT-4o mini", provider: "OpenAI" },
  { id: "gpt-4o", label: "GPT-4o", provider: "OpenAI" },
  { id: "gpt-4.1-mini", label: "GPT-4.1 mini", provider: "OpenAI" },
  { id: "deepseek-chat", label: "DeepSeek Chat", provider: "DeepSeek" },
  { id: "deepseek-reasoner", label: "DeepSeek Reasoner", provider: "DeepSeek" },
  { id: "qwen-plus", label: "Qwen Plus", provider: "Alibaba" },
];

export class ModelPicker {
  public presets(): ModelPreset[] {
    return MODEL_PRESETS.slice();
  }

  public current(): string {
    const configured = String(getPref("model") ?? "").trim();
    return configured || "gpt-4o-mini";
  }

  public resolve(requested?: string): string {
    const value = String(requested ?? "").trim();
    return value || this.current();
  }
}
