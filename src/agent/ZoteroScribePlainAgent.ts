import { OpenAIClient } from "../llm/OpenAIClient";
import type { ChatMessage } from "../types";
import type { ZoteroService } from "../zotero/ZoteroService";
import { ToolRegistry } from "./tools";
import { getPref } from "../utils/prefs";

export interface AgentRunOptions {
  onEvent?: (event: {
    type: "tool-start" | "tool-result" | "status";
    text: string;
  }) => void;
  approveWrite?: (
    tool: string,
    args: Record<string, unknown>,
  ) => Promise<boolean>;
}

interface AgentOptions {
  zotero: ZoteroService;
  client?: OpenAIClient;
}

/**
 * Plain tool-calling agent. It owns the tool loop, memory and final answer;
 * the chat view only renders the events it emits.
 */
export default class ZoteroScribePlainAgent {
  public memory: { messages: ChatMessage[]; lastRun?: number };
  public lastFinalAnswer = "";
  public readonly tools: ToolRegistry;
  private readonly client: OpenAIClient;
  private disposed = false;
  private readonly maxSteps = 8;

  constructor(options: AgentOptions) {
    this.client = options.client ?? new OpenAIClient();
    this.tools = new ToolRegistry(options.zotero);
    this.memory = { messages: [] };
  }

  public init(): void {
    this.disposed = false;
  }

  public async run(
    prompt: string,
    options: AgentRunOptions = {},
  ): Promise<string> {
    if (this.disposed) throw new Error("Agent has been disposed.");
    this.tools.beginRun();
    try {
      return await this.runLoop(prompt, options);
    } finally {
      this.tools.endRun();
    }
  }

  private async runLoop(
    prompt: string,
    options: AgentRunOptions = {},
  ): Promise<string> {
    this.memory.lastRun = Date.now();
    this.lastFinalAnswer = "";
    const configuredLimit = Number(getPref("agent.historyLimit") ?? 50);
    const historyLimit = Number.isFinite(configuredLimit)
      ? Math.max(1, Math.min(100, configuredLimit))
      : 50;
    const messages: ChatMessage[] = [
      {
        role: "system",
        content:
          "You are Zotero Scribe's Zotero agent. Use the available tools to inspect the library, PDFs and notes before answering. " +
          "Never invent item IDs or quotes. Ask for approval before any write. Return a concise Markdown answer in the user's language.",
      },
      ...this.memory.messages.slice(-historyLimit),
      { role: "user", content: prompt },
    ];
    let finalAnswer = "";
    for (let step = 0; step < this.maxSteps; step += 1) {
      const completion = await this.client.chat(messages, {
        tools: this.tools.schema(),
      });
      if (!completion.toolCalls.length) {
        finalAnswer = completion.content.trim();
        break;
      }
      messages.push({
        role: "assistant",
        content: completion.content,
        toolCalls: completion.toolCalls,
      });
      for (const toolCall of completion.toolCalls) {
        const name = toolCall.function?.name ?? "";
        let args: Record<string, unknown>;
        try {
          args = JSON.parse(toolCall.function?.arguments || "{}");
        } catch {
          args = {};
        }
        options.onEvent?.({ type: "tool-start", text: `调用工具：${name}` });
        if (this.tools.isWrite(name)) {
          const approved = options.approveWrite
            ? await options.approveWrite(name, args)
            : false;
          if (!approved) {
            messages.push({
              role: "tool",
              toolCallId: toolCall.id,
              name,
              content: JSON.stringify({ error: "User denied the write." }),
            });
            options.onEvent?.({ type: "tool-result", text: `已取消：${name}` });
            continue;
          }
        }
        let result: string;
        try {
          result = await this.tools.execute(name, args);
        } catch (error) {
          result = JSON.stringify({
            error: error instanceof Error ? error.message : String(error),
          });
        }
        messages.push({
          role: "tool",
          toolCallId: toolCall.id,
          name,
          content: result,
        });
        options.onEvent?.({
          type: "tool-result",
          text: `${name}：${truncate(result, 220)}`,
        });
      }
    }
    if (!finalAnswer) {
      options.onEvent?.({
        type: "status",
        text: "达到工具调用上限，返回最后结果。",
      });
      finalAnswer = this.lastFinalAnswer || "未能生成最终回答。";
    }
    this.lastFinalAnswer = finalAnswer;
    const followUp: ChatMessage[] = [
      { role: "user", content: prompt },
      { role: "assistant", content: finalAnswer },
    ];
    this.memory.messages = [...this.memory.messages, ...followUp].slice(
      -historyLimit * 2,
    );
    return finalAnswer;
  }

  public dispose(): void {
    this.disposed = true;
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
