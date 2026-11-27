import { config } from "../../package.json";
import type { AskOptions, ChatMessage, ContextDocument } from "../types";
import { OpenAIClient } from "../llm/OpenAIClient";
import { ConversationStore } from "./ConversationStore";
import { renderMarkdown } from "./Markdown";
import { getPref, setPref } from "../utils/prefs";
import { MODEL_PRESETS } from "../models/ModelPicker";

export interface AgentRunner {
  run(
    prompt: string,
    options?: {
      onEvent?: (event: AgentEvent) => void;
      approveWrite?: (
        tool: string,
        args: Record<string, unknown>,
      ) => Promise<boolean>;
    },
  ): Promise<string>;
  dispose?(): void;
}

export interface AgentEvent {
  type: "tool-start" | "tool-result" | "status";
  text: string;
}

interface ChatViewOptions {
  window: Window;
  namespace: string;
  agent?: AgentRunner;
}

const PANEL_ID = "zoterogpt-panel";
const STYLE_ID = "zoterogpt-panel-style";

/**
 * The chat surface is a standalone business component: it owns DOM state,
 * transcript persistence, prompt composition and agent/chat switching. It
 * exposes the same `ask/show/setText` contract that menu and reader actions use.
 */
export class ChatView {
  public messages: ChatMessage[] = [];
  public readonly window: Window;
  public readonly store: ConversationStore;
  public readonly ready: Promise<void>;
  private readonly client = new OpenAIClient();
  private readonly agent?: AgentRunner;
  private root?: HTMLElement;
  private messagesEl?: HTMLElement;
  private inputEl?: HTMLTextAreaElement;
  private statusEl?: HTMLElement;
  private agentButton?: HTMLButtonElement;
  private sendButton?: HTMLButtonElement;
  private agentEnabled = false;
  private disposed = false;

  constructor(options: ChatViewOptions) {
    this.window = options.window;
    this.agent = options.agent;
    this.store = new ConversationStore(options.namespace);
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    await this.store.load();
    if (this.disposed) return;
    this.messages = this.store.messages.slice();
    this.build();
    this.renderTranscript();
  }

  public show(): void {
    this.build();
    if (!this.root) return;
    this.root.hidden = false;
    this.inputEl?.focus();
    void this.ready.then(() => this.renderTranscript());
  }

  public hide(): void {
    if (this.root) this.root.hidden = true;
  }

  public toggle(): void {
    if (!this.root) this.build();
    if (!this.root) return;
    if (this.root.hidden) this.show();
    else this.hide();
  }

  public setText(text: string, _complete = true): void {
    this.writeAssistant(text);
    this.setStatus("");
  }

  public insertAuxiliary(content: string): void {
    this.build();
    if (!this.messagesEl) return;
    const node = this.window.document.createElement("div");
    node.className = "zgp-aux";
    node.textContent = content;
    this.messagesEl.appendChild(node);
    this.scrollToBottom();
  }

  public async ask(
    prompt: string,
    documents: ContextDocument[] = [],
    images: unknown[] = [],
    options: AskOptions = {},
  ): Promise<string> {
    await this.ready;
    this.build();
    const userMessage: ChatMessage = { role: "user", content: prompt };
    this.messages.push(userMessage);
    this.appendMessage("user", prompt);
    const assistant = this.appendMessage("assistant", "");
    const promptWithContext = composePrompt(prompt, documents);
    const assistantText = await this.generate(
      promptWithContext,
      images,
      assistant,
      options,
    );
    this.messages.push({ role: "assistant", content: assistantText });
    await this.store.replace(this.messages);
    return assistantText;
  }

  public async clear(): Promise<void> {
    await this.ready;
    this.messages = [];
    this.messagesEl?.replaceChildren();
    await this.store.clear();
    this.setStatus("");
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.agent?.dispose?.();
    this.root?.remove();
    this.root = undefined;
  }

  private async generate(
    prompt: string,
    images: unknown[],
    assistant: HTMLElement,
    options: AskOptions,
  ): Promise<string> {
    try {
      this.setBusy(true);
      this.setStatus("正在生成…");
      const hasAgent = this.agentEnabled && this.agent;
      if (hasAgent) {
        const result = await this.agent!.run(prompt, {
          onEvent: (event) => this.appendAgentEvent(assistant, event),
          approveWrite: async (tool, args) =>
            this.window.confirm(
              `Agent 请求执行写操作：${tool}\n参数：${JSON.stringify(args)}\n是否允许？`,
            ),
        });
        this.writeAssistant(result, assistant);
        this.setStatus("");
        return result;
      }
      const visualImages = images.filter(
        (image): image is string =>
          typeof image === "string" && image.startsWith("data:image/"),
      );
      if (visualImages.length) {
        const visualResult = await this.client.completeWithImages(
          prompt,
          visualImages,
        );
        this.writeAssistant(visualResult, assistant);
        this.setStatus("");
        return visualResult;
      }
      let streamed = "";
      const history = this.messages
        .slice(0, -1)
        .filter(
          (message) => message.role === "user" || message.role === "assistant",
        )
        .slice(-Number(getPref("chatNumber") ?? 20))
        .map((message) => ({
          role: message.role as "user" | "assistant",
          content: message.content,
        }));
      const result = await this.client.complete(
        [...history, { role: "user" as const, content: prompt }],
        {
          onToken: (token) => {
            streamed += token;
            this.updateAssistant(assistant, streamed);
          },
        },
      );
      this.writeAssistant(result || streamed, assistant);
      this.setStatus("");
      return result || streamed;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const hint = `请求失败：${message}`;
      this.writeAssistant(hint, assistant);
      this.setStatus("");
      return hint;
    } finally {
      this.setBusy(false);
      void images;
      void options;
    }
  }

  private build(): void {
    if (this.root || this.disposed) return;
    const doc = this.window.document;
    if (!doc) return;
    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = PANEL_CSS;
      const parent = doc.head ?? doc.documentElement;
      parent?.appendChild(style);
    }
    const existing = doc.getElementById(PANEL_ID);
    existing?.remove();
    const root = doc.createElement("aside");
    root.id = PANEL_ID;
    root.className = "zgp-panel";
    root.hidden = true;
    const header = doc.createElement("header");
    header.className = "zgp-header";
    const title = doc.createElement("span");
    title.className = "zgp-title";
    title.textContent = config.addonName;
    const model = doc.createElement("select");
    model.className = "zgp-model";
    model.title = "模型";
    model.setAttribute("aria-label", "模型");
    for (const preset of MODEL_PRESETS) {
      const option = doc.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      model.appendChild(option);
    }
    model.value = String(getPref("model") ?? MODEL_PRESETS[0].id);
    model.addEventListener("change", () => {
      setPref("model", model.value);
    });
    const actions = doc.createElement("div");
    actions.className = "zgp-actions";
    const agentButton = doc.createElement("button");
    agentButton.type = "button";
    agentButton.textContent = "Agent";
    agentButton.className = "zgp-chip";
    agentButton.addEventListener("click", () => {
      this.agentEnabled = !this.agentEnabled;
      agentButton.dataset.active = String(this.agentEnabled);
      this.setStatus(this.agentEnabled ? "Agent 模式" : "");
    });
    const newButton = doc.createElement("button");
    newButton.type = "button";
    newButton.textContent = "＋";
    newButton.title = "新对话";
    newButton.addEventListener("click", () => void this.clear());
    const closeButton = doc.createElement("button");
    closeButton.type = "button";
    closeButton.textContent = "×";
    closeButton.title = "关闭";
    closeButton.addEventListener("click", () => this.hide());
    actions.append(agentButton, newButton, closeButton);
    header.append(title, model, actions);

    const messagesEl = doc.createElement("div");
    messagesEl.className = "zgp-messages";
    const composer = doc.createElement("div");
    composer.className = "zgp-composer";
    const input = doc.createElement("textarea");
    input.rows = 2;
    input.placeholder = "输入问题，Enter 发送，Shift+Enter 换行";
    input.addEventListener("keydown", (event: Event) => {
      const keyboard = event as KeyboardEvent;
      if (keyboard.key === "Enter" && !keyboard.shiftKey) {
        keyboard.preventDefault();
        void this.sendFromComposer();
      }
    });
    const send = doc.createElement("button");
    send.type = "button";
    send.textContent = "发送";
    send.addEventListener("click", () => void this.sendFromComposer());
    const status = doc.createElement("div");
    status.className = "zgp-status";
    composer.append(input, send);
    root.append(header, messagesEl, composer, status);
    (doc.documentElement as HTMLElement).appendChild(root);
    this.root = root;
    this.messagesEl = messagesEl;
    this.inputEl = input;
    this.sendButton = send;
    this.statusEl = status;
    this.agentButton = agentButton;
    this.renderTranscript();
  }

  private renderTranscript(): void {
    if (!this.messagesEl) return;
    this.messagesEl.replaceChildren();
    for (const message of this.messages) {
      this.appendMessage(message.role, message.content);
    }
  }

  private async sendFromComposer(): Promise<void> {
    const text = this.inputEl?.value.trim() ?? "";
    if (!text) return;
    if (this.inputEl) this.inputEl.value = "";
    await this.ask(text);
  }

  private appendMessage(
    role: string,
    content: ChatMessage["content"],
  ): HTMLElement {
    this.build();
    const text = messageText(content);
    const doc = this.window.document;
    const wrapper = doc.createElement("div");
    wrapper.className = `zgp-message zgp-${role}`;
    const bubble = doc.createElement("div");
    bubble.className = "zgp-bubble";
    bubble.dataset.raw = text;
    bubble.innerHTML = renderMarkdown(text);
    wrapper.appendChild(bubble);
    this.messagesEl?.appendChild(wrapper);
    this.scrollToBottom();
    return bubble;
  }

  private writeAssistant(text: string, element?: HTMLElement): void {
    const target = element ?? this.lastAssistant();
    if (!target) return;
    target.dataset.raw = text;
    target.innerHTML = renderMarkdown(text);
    this.scrollToBottom();
  }

  private updateAssistant(element: HTMLElement, text: string): void {
    element.dataset.raw = text;
    element.innerHTML = renderMarkdown(text);
    this.scrollToBottom();
  }

  private lastAssistant(): HTMLElement | undefined {
    const nodes = this.messagesEl?.querySelectorAll(".zgp-assistant");
    const last = nodes?.[nodes.length - 1] as HTMLElement | undefined;
    return last?.querySelector(".zgp-bubble") as HTMLElement | undefined;
  }

  private appendAgentEvent(assistant: HTMLElement, event: AgentEvent): void {
    const line = this.window.document.createElement("div");
    line.className = "zgp-agent-event";
    line.textContent = event.text;
    assistant.appendChild(line);
    this.scrollToBottom();
  }

  private setStatus(text: string): void {
    if (this.statusEl) this.statusEl.textContent = text;
  }

  private setBusy(busy: boolean): void {
    if (this.sendButton) this.sendButton.disabled = busy;
    if (this.inputEl) this.inputEl.disabled = busy;
  }

  private scrollToBottom(): void {
    if (!this.messagesEl) return;
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }
}

function composePrompt(prompt: string, documents: ContextDocument[]): string {
  if (!documents.length) return prompt;
  const context = documents
    .map((document, index) => {
      const title = String(document.metadata?.title || `Document ${index + 1}`);
      return `[${title}]\n${document.pageContent}`;
    })
    .join("\n\n");
  return `${prompt}\n\n<context>\n${context}\n</context>`;
}

const PANEL_CSS = `
#zoterogpt-panel {
  position: fixed;
  z-index: 2147483646;
  top: 38px;
  right: 0;
  bottom: 0;
  width: min(520px, 55vw);
  min-width: 320px;
  display: flex;
  flex-direction: column;
  background: var(--material-background, #fff);
  color: var(--fill-primary, #222);
  border-left: 1px solid var(--color-border50, #ccc);
  box-shadow: -8px 0 24px rgba(0,0,0,.12);
  font: 13px/1.5 system-ui, -apple-system, sans-serif;
}
#zoterogpt-panel[hidden] { display: none !important; }
.zgp-header {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--color-border50, #ddd);
  background: var(--material-toolbar, var(--material-background, #f7f7f7));
  -moz-window-dragging: no-drag;
}
.zgp-model {
  max-width: 8.5rem;
  border: 1px solid var(--zgp-border);
  border-radius: 5px;
  background: transparent;
  color: var(--zgp-fg);
  font: inherit;
  font-size: 0.78rem;
  padding: 0.2rem 0.25rem;
}
.zgp-title { font-weight: 600; font-size: 13px; }
.zgp-actions { display: flex; align-items: center; gap: 4px; }
.zgp-actions button {
  appearance: none; border: 0; background: transparent; color: var(--fill-secondary, #555);
  width: 26px; height: 24px; border-radius: 5px; cursor: pointer; font: inherit;
}
.zgp-actions button:hover { background: var(--fill-quinary, rgba(0,0,0,.08)); }
.zgp-chip {
  width: auto !important; padding: 0 8px !important; font-size: 11px !important;
  border: 1px solid var(--color-border50, #ccc) !important; border-radius: 999px !important;
}
.zgp-chip[data-active="true"] { color: var(--accent-blue, #4072e5) !important; border-color: currentColor !important; }
.zgp-messages { flex: 1; overflow: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.zgp-message { display: flex; }
.zgp-user { justify-content: flex-end; }
.zgp-bubble {
  max-width: 90%; padding: 8px 11px; border-radius: 10px;
  background: var(--fill-quinary, #f0f0f0); overflow-wrap: anywhere;
}
.zgp-user .zgp-bubble { background: var(--accent-blue10, #e8efff); }
.zgp-assistant .zgp-bubble { max-width: 98%; background: transparent; padding: 0; }
.zgp-bubble :is(p, ul, ol, blockquote, pre, table, h1, h2, h3, h4) { margin: 0 0 .55em; }
.zgp-bubble pre, .zgp-bubble code { font-family: ui-monospace, monospace; }
.zgp-bubble pre { overflow: auto; padding: 8px; background: var(--fill-quinary, #f2f2f2); border-radius: 6px; }
.zgp-bubble a { color: var(--accent-blue, #4072e5); }
.zgp-aux { color: var(--fill-secondary); font-size: 11px; padding: 2px 4px; }
.zgp-agent-event {
  margin-top: 6px; padding: 4px 7px; border-left: 2px solid var(--accent-blue, #4072e5);
  color: var(--fill-secondary, #666); font-size: 11px; background: var(--fill-quinary, #f6f6f6);
}
.zgp-composer {
  display: flex; gap: 8px; align-items: flex-end; padding: 10px 12px;
  border-top: 1px solid var(--color-border50, #ddd);
}
.zgp-composer textarea {
  flex: 1; resize: none; box-sizing: border-box; min-height: 36px; max-height: 160px;
  padding: 8px 10px; border: 1px solid var(--color-border50, #ccc); border-radius: 7px;
  background: var(--material-background, #fff); color: inherit; font: inherit;
}
.zgp-composer button {
  appearance: none; border: 0; border-radius: 7px; padding: 8px 14px;
  background: var(--accent-blue, #4072e5); color: #fff; cursor: pointer; font: inherit;
}
.zgp-composer button:disabled { opacity: .5; cursor: default; }
.zgp-status { min-height: 18px; padding: 0 12px 8px; color: var(--fill-secondary, #777); font-size: 11px; }
`;

function messageText(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}
