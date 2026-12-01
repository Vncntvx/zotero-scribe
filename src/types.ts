export type MessageRole = "user" | "assistant" | "system" | "tool";

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: string } };

export interface ChatMessage {
  role: MessageRole;
  content: string | ChatContentPart[];
  name?: string;
  toolCallId?: string;
  toolCalls?: ToolCall[];
}

export interface ContextDocument {
  pageContent: string;
  metadata?: Record<string, unknown> & { id?: number; title?: string };
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatCompletion {
  content: string;
  toolCalls: ToolCall[];
  finishReason?: string;
  reasoning?: string;
}

export interface ChatOptions {
  onToken?: (token: string) => void;
  tools?: unknown[];
  signal?: AbortSignal;
}

export interface AskOptions {
  isolated?: boolean;
  requireCompleteResponse?: boolean;
  longFormOutput?: boolean;
  [key: string]: unknown;
}
