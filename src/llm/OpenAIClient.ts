import { getPref, setPref } from "../utils/prefs";
import { ModelPicker } from "../models/ModelPicker";
import type {
  ChatCompletion,
  ChatMessage,
  ChatOptions,
  ToolCall,
} from "../types";

interface RequestMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | Array<Record<string, unknown>>;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface RawUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
}

interface RawChatResponse {
  usage?: RawUsage;
  choices?: Array<{
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
      tool_calls?: ToolCall[];
    };
    finish_reason?: string;
  }>;
  error?: { message?: string; code?: string; type?: string };
}

/**
 * OpenAI-compatible chat-completions client. Endpoint resolution lives here so
 * every consumer uses the same URL and parameter rules.
 */
export class OpenAIClient {
  public lastReasoning = "";

  public async complete(
    messages: ChatMessage[],
    options: ChatOptions = {},
  ): Promise<string> {
    const response = await this.request(messages, options, false);
    return response.content;
  }

  public async chat(
    messages: ChatMessage[],
    options: ChatOptions = {},
  ): Promise<ChatCompletion> {
    return this.request(messages, options, true);
  }

  public async completeWithImage(
    prompt: string,
    imageDataURL: string,
  ): Promise<string> {
    return this.completeWithImages(prompt, [imageDataURL]);
  }

  public async completeWithImages(
    prompt: string,
    imageDataURLs: string[],
  ): Promise<string> {
    const message: ChatMessage = {
      role: "user",
      content: [
        { type: "text", text: prompt },
        ...imageDataURLs.slice(0, 8).map((url) => ({
          type: "image_url" as const,
          image_url: { url },
        })),
      ],
    };
    const response = await this.request([message], {}, false);
    return response.content;
  }

  public endpoint(): string {
    const raw = String(getPref("api") ?? "").trim();
    if (!raw) return "";
    const mode = String(getPref("api.urlMode") ?? "full").trim();
    const base = raw.replace(/\/+$/, "");
    if (mode === "full") {
      if (/\/chat\/completions(?:\?|$)/.test(base)) return base;
      throw new Error(
        "The API is configured as a full URL but does not end in /chat/completions. Switch URL mode to Base URL or enter a full chat-completions endpoint.",
      );
    }
    if (/\/chat\/completions(?:\?|$)/.test(base)) return base;
    if (/\/v1$/.test(base)) return `${base}/chat/completions`;
    return `${base}/v1/chat/completions`;
  }

  private requestPayload(
    messages: ChatMessage[],
    options: ChatOptions,
    withTools: boolean,
    stream: boolean,
  ): Record<string, unknown> {
    const systemPrompt = String(getPref("prompt.system") ?? "").trim();
    const requestMessages: RequestMessage[] = [];
    if (systemPrompt) {
      requestMessages.push({ role: "system", content: systemPrompt });
    }
    for (const message of messages) {
      if (message.role === "tool") {
        requestMessages.push({
          role: "tool",
          content: message.content,
          tool_call_id: message.toolCallId,
          name: message.name,
        });
      } else if (message.role === "assistant" && message.toolCalls?.length) {
        requestMessages.push({
          role: "assistant",
          content: message.content || "",
          tool_calls: message.toolCalls,
        });
      } else {
        requestMessages.push({
          role: message.role as "system" | "user" | "assistant",
          content: message.content,
        });
      }
    }
    const payload: Record<string, unknown> = {
      model: new ModelPicker().current(),
      messages: requestMessages,
      stream,
    };
    if (getPref("headers.temperature") !== false) {
      const temperature = Number(getPref("temperature") ?? 1);
      if (Number.isFinite(temperature)) payload.temperature = temperature;
    }
    if (getPref("headers.maxTokens") !== false) {
      const maxTokens = Number(getPref("maxTokens") ?? 0);
      if (maxTokens > 0) payload.max_tokens = maxTokens;
    }
    if (getPref("headers.reasoningEffort") === true) {
      const effort = String(getPref("reasoningEffort") ?? "").trim();
      if (effort) payload.reasoning_effort = effort;
    }
    if (withTools && options.tools?.length) {
      payload.tools = options.tools;
      payload.tool_choice = "auto";
    }
    const extra = String(getPref("extraParams") ?? "{}").trim();
    if (extra) {
      try {
        Object.assign(payload, JSON.parse(extra));
      } catch {
        // Invalid extra parameters must not block a normal request.
      }
    }
    return payload;
  }

  private async request(
    messages: ChatMessage[],
    options: ChatOptions,
    withTools: boolean,
  ): Promise<ChatCompletion> {
    this.lastReasoning = "";
    const endpoint = this.endpoint();
    const secret = String(getPref("secretKey") ?? "").trim();
    if (!endpoint) throw new Error("请先在设置中填写 API 地址。");
    if (!secret) throw new Error("请先在设置中填写 API Key。");
    const wantsStream = Boolean(options.onToken) && !withTools;
    const body = JSON.stringify(
      this.requestPayload(messages, options, withTools, wantsStream),
    );
    let streamed = "";
    let lastParsedLength = 0;
    let streamBuffer = "";
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
    };
    try {
      const xhr = (await Zotero.HTTP.request("POST", endpoint, {
        body,
        headers,
        responseType: "text",
        timeout: 120000,
        requestObserver: wantsStream
          ? (request: XMLHttpRequest) => {
              request.onprogress = () => {
                const raw = String(request.responseText ?? "");
                if (!raw) return;
                streamBuffer += raw.slice(lastParsedLength);
                lastParsedLength = raw.length;
                const lines = streamBuffer.split("\n");
                streamBuffer = lines.pop() ?? "";
                streamed += parseSse(lines.join("\n"), options);
              };
            }
          : undefined,
      } as Parameters<typeof Zotero.HTTP.request>[2])) as XMLHttpRequest;
      if (streamBuffer) {
        streamed += parseSse(streamBuffer, options);
        streamBuffer = "";
      }
      const raw =
        typeof xhr.response === "string" ? xhr.response : xhr.responseText;
      const data = parseResponseBody(String(raw ?? ""));
      recordUsage(data.usage);
      const message = data.choices?.[0]?.message;
      if (!message) {
        throw new Error(data.error?.message ?? "API 返回了空响应。");
      }
      const content = textOf(message.content);
      const reasoning = String(
        message.reasoning_content ?? message.reasoning ?? "",
      ).trim();
      if (reasoning) this.lastReasoning = reasoning;
      if (content && wantsStream && !streamed) options.onToken?.(content);
      return {
        content: content || streamed,
        toolCalls: message.tool_calls ?? [],
        finishReason: data.choices?.[0]?.finish_reason,
        reasoning,
      };
    } catch (error) {
      throw new Error(apiErrorMessage(error, endpoint), { cause: error });
    }
  }
}

function recordUsage(usage?: RawUsage): void {
  if (!usage) return;
  const current: {
    requests?: number;
    inputTokens?: number;
    outputTokens?: number;
  } = (() => {
    try {
      return JSON.parse(String(getPref("usageStats") ?? "{}"));
    } catch {
      return {};
    }
  })();
  setPref(
    "usageStats",
    JSON.stringify({
      requests: Number(current.requests ?? 0) + 1,
      inputTokens:
        Number(current.inputTokens ?? 0) +
        Number(usage.prompt_tokens ?? usage.input_tokens ?? 0),
      outputTokens:
        Number(current.outputTokens ?? 0) +
        Number(usage.completion_tokens ?? usage.output_tokens ?? 0),
    }),
  );
}

function textOf(content: ChatMessage["content"] | null | undefined): string {
  if (typeof content === "string") return content;
  if (!content) return "";
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

function parseResponseBody(raw: string): RawChatResponse {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(trimmed) as RawChatResponse;
  } catch {
    // Some compatible providers end a stream with usage-only lines.
    const dataLines = trimmed
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line && line !== "[DONE]");
    let content = "";
    let finishReason: string | undefined;
    for (const line of dataLines) {
      try {
        const chunk = JSON.parse(line) as RawChatResponse;
        content += chunk.choices?.[0]?.message?.content ?? "";
        finishReason ??= chunk.choices?.[0]?.finish_reason;
      } catch {
        // A malformed SSE frame should not discard prior content.
      }
    }
    return { choices: [{ message: { content }, finish_reason: finishReason }] };
  }
}

function parseSse(raw: string, options: ChatOptions): string {
  let output = "";
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const chunk = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string } }>;
      };
      const token = chunk.choices?.[0]?.delta?.content;
      if (token) {
        output += token;
        options.onToken?.(token);
      }
    } catch {
      // Ignore partial frames; the next progress event contains the rest.
    }
  }
  return output;
}

function apiErrorMessage(error: unknown, endpoint: string): string {
  const candidate = error as {
    message?: string;
    xmlhttp?: { response?: string; status?: number };
  };
  const response = candidate.xmlhttp?.response;
  if (response) {
    try {
      const parsed = JSON.parse(response) as RawChatResponse;
      if (parsed.error?.message) return parsed.error.message;
    } catch {
      // Fall through to the plain response text.
    }
  }
  return candidate.message || `请求 ${endpoint} 失败。`;
}
