import { getPref } from "../utils/prefs";

/**
 * Model selection is a first-class business concern: it resolves the model
 * configured for the chat endpoint and exposes the presets shown in settings.
 */
export interface ModelPreset {
  id: string;
  label: string;
  provider: string;
}

export const MODEL_PRESETS: ModelPreset[] = [
  { id: "gpt-4o-mini", label: "GPT-4o mini", provider: "OpenAI" },
  { id: "gpt-4o", label: "GPT-4o", provider: "OpenAI" },
  { id: "deepseek-v4", label: "DeepSeek V4", provider: "DeepSeek" },
  { id: "gemini-3-pro-preview", label: "Gemini 3 Pro", provider: "Google" },
  { id: "claude-sonnet", label: "Claude Sonnet", provider: "Anthropic" },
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
    if (!value) return this.current();
    return MODEL_PRESETS.some((preset) => preset.id === value)
      ? value
      : this.current();
  }
}
