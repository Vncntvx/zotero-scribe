import { config } from "../../package.json";
import type { AskOptions, ChatMessage, ContextDocument } from "../types";
import { OpenAIClient } from "../llm/OpenAIClient";
import { getConnectorService } from "../connector/ConnectorService";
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

const PANEL_ID = "zoteroscribe-panel";
const STYLE_ID = "zoteroscribe-panel-style";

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
    node.className = "zs-aux";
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
        const permissionMode = String(
          getPref("agent.permissionMode") ?? "confirm-writes",
        );
        const result = await this.agent!.run(prompt, {
          onEvent: (event) => this.appendAgentEvent(assistant, event),
          approveWrite: async (tool, args) => {
            if (permissionMode === "auto-approve") return true;
            if (permissionMode === "read-only") return false;
            return this.window.confirm(
              `Agent 请求执行写操作：${tool}\n参数：${JSON.stringify(args)}\n是否允许？`,
            );
          },
        });
        this.writeAssistant(result, assistant);
        this.appendReasoning(assistant, this.client.lastReasoning);
        this.setStatus("");
        return result;
      }
      const connector = getConnectorService();
      if (connector.isAvailable()) {
        const browserAI = connector.snapshot().ai || "浏览器 AI";
        this.setStatus(`等待 ${browserAI} 回答…`);
        const result = await connector.ask(prompt, images, (text) => {
          this.updateAssistant(assistant, text);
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
        this.appendReasoning(assistant, this.client.lastReasoning);
        this.setStatus("");
        return visualResult;
      }
      let streamed = "";
      const configuredLimit = Number(getPref("chatNumber") ?? 20);
      const historyLimit = Number.isFinite(configuredLimit)
        ? Math.max(1, Math.min(100, configuredLimit))
        : 20;
      const limitHistory = getPref("chatNumber.enabled") !== false;
      const priorMessages = this.messages
        .slice(0, -1)
        .filter(
          (message) => message.role === "user" || message.role === "assistant",
        );
      const history = (
        limitHistory && Number.isFinite(historyLimit)
          ? priorMessages.slice(-Math.max(1, historyLimit))
          : priorMessages
      ).map((message) => ({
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
      this.appendReasoning(assistant, this.client.lastReasoning);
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
    root.className = "zs-panel";
    root.hidden = true;
    const header = doc.createElement("header");
    header.className = "zs-header";
    const title = doc.createElement("span");
    title.className = "zs-title";
    title.textContent = config.addonName;
    const model = doc.createElement("select");
    model.className = "zs-model";
    model.title = "模型";
    model.setAttribute("aria-label", "模型");
    for (const preset of MODEL_PRESETS) {
      const option = doc.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      model.appendChild(option);
    }
    const configuredModel = String(getPref("model") ?? MODEL_PRESETS[0].id);
    if (!MODEL_PRESETS.some((preset) => preset.id === configuredModel)) {
      const option = doc.createElement("option");
      option.value = configuredModel;
      option.textContent = configuredModel;
      model.appendChild(option);
    }
    model.value = configuredModel;
    model.addEventListener("change", () => {
      setPref("model", model.value);
    });
    const actions = doc.createElement("div");
    actions.className = "zs-actions";
    const agentButton = doc.createElement("button");
    agentButton.type = "button";
    agentButton.textContent = "Agent";
    agentButton.className = "zs-chip";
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
    messagesEl.className = "zs-messages";
    const composer = doc.createElement("div");
    composer.className = "zs-composer";
    const promptSelect = doc.createElement("select");
    promptSelect.className = "zs-prompt-select";
    promptSelect.title = "快捷 Prompt";
    const promptPlaceholder = doc.createElement("option");
    promptPlaceholder.value = "";
    promptPlaceholder.textContent = "Prompt";
    promptSelect.appendChild(promptPlaceholder);
    for (const prompt of readPromptEntries()) {
      const option = doc.createElement("option");
      option.value = prompt.text;
      option.textContent = prompt.name;
      promptSelect.appendChild(option);
    }
    promptSelect.addEventListener("change", () => {
      if (!promptSelect.value) return;
      input.value = promptSelect.value;
      promptSelect.value = "";
      input.focus();
    });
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
    status.className = "zs-status";
    composer.append(promptSelect, input, send);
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
    wrapper.className = `zs-message zs-${role}`;
    const bubble = doc.createElement("div");
    bubble.className = "zs-bubble";
    bubble.dataset.raw = text;
    bubble.innerHTML = renderMarkdown(text);
    wrapper.appendChild(bubble);
    if (role === "assistant") wrapper.appendChild(this.messageTools(bubble));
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

  private messageTools(bubble: HTMLElement): HTMLElement {
    const doc = this.window.document;
    const tools = doc.createElement("div");
    tools.className = "zs-message-tools";
    const copy = doc.createElement("button");
    copy.type = "button";
    copy.textContent = "复制";
    copy.addEventListener("click", () => {
      const raw = bubble.dataset.raw ?? "";
      const reasoning = bubble.dataset.reasoning ?? "";
      const include =
        getPref("clipboard.preserveReasoning") === true && reasoning;
      const text = include ? `${raw}\n\n---\n思考过程：\n${reasoning}` : raw;
      void copyToClipboard(text).then(() => this.setStatus("已复制"));
    });
    const save = doc.createElement("button");
    save.type = "button";
    save.textContent = "存为笔记";
    save.hidden = getPref("note.preserveReasoning") !== true;
    save.addEventListener("click", () => void this.saveAsNote(bubble));
    tools.append(copy, save);
    return tools;
  }

  private appendReasoning(bubble: HTMLElement, reasoning: string): void {
    const text = String(reasoning ?? "").trim();
    if (!text) return;
    bubble.dataset.reasoning = text;
    const wrapper = bubble.parentElement;
    if (!wrapper) return;
    const doc = this.window.document;
    const details = doc.createElement("details");
    details.className = "zs-reasoning";
    const summary = doc.createElement("summary");
    summary.textContent = "思考过程";
    const pre = doc.createElement("pre");
    pre.textContent = text;
    details.append(summary, pre);
    wrapper.insertBefore(details, bubble.nextSibling);
    this.scrollToBottom();
  }

  private async saveAsNote(bubble: HTMLElement): Promise<void> {
    const raw = bubble.dataset.raw ?? "";
    if (!raw.trim()) return;
    const include = getPref("note.preserveReasoning") === true;
    const reasoning = bubble.dataset.reasoning ?? "";
    const html =
      bubble.innerHTML +
      (include && reasoning
        ? `<h3>思考过程</h3><pre>${escapeHTML(reasoning)}</pre>`
        : "");
    const note = new Zotero.Item("note");
    note.setNote(html);
    note.addTag("Zotero Scribe");
    await note.saveTx();
    this.setStatus("已保存为笔记");
  }

  private lastAssistant(): HTMLElement | undefined {
    const nodes = this.messagesEl?.querySelectorAll(".zs-assistant");
    const last = nodes?.[nodes.length - 1] as HTMLElement | undefined;
    return last?.querySelector(".zs-bubble") as HTMLElement | undefined;
  }

  private appendAgentEvent(assistant: HTMLElement, event: AgentEvent): void {
    const line = this.window.document.createElement("div");
    line.className = "zs-agent-event";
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

async function copyToClipboard(text: string): Promise<void> {
  const nav = globalThis.navigator as Navigator & { clipboard?: Clipboard };
  if (nav?.clipboard?.writeText) {
    await nav.clipboard.writeText(text);
    return;
  }
  const win = Zotero.getMainWindow() as Window & {
    Zotero_Utilities?: { copyTextToClipboard?: (value: string) => void };
  };
  win?.Zotero_Utilities?.copyTextToClipboard?.(text);
}

function escapeHTML(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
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
#zoteroscribe-panel {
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
#zoteroscribe-panel[hidden] { display: none !important; }
.zs-header {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--color-border50, #ddd);
  background: var(--material-toolbar, var(--material-background, #f7f7f7));
  -moz-window-dragging: no-drag;
}
.zs-model {
  max-width: 8.5rem;
  border: 1px solid var(--zs-border);
  border-radius: 5px;
  background: transparent;
  color: var(--zs-fg);
  font: inherit;
  font-size: 0.78rem;
  padding: 0.2rem 0.25rem;
}
.zs-title { font-weight: 600; font-size: 13px; }
.zs-actions { display: flex; align-items: center; gap: 4px; }
.zs-actions button {
  appearance: none; border: 0; background: transparent; color: var(--fill-secondary, #555);
  width: 26px; height: 24px; border-radius: 5px; cursor: pointer; font: inherit;
}
.zs-actions button:hover { background: var(--fill-quinary, rgba(0,0,0,.08)); }
.zs-chip {
  width: auto !important; padding: 0 8px !important; font-size: 11px !important;
  border: 1px solid var(--color-border50, #ccc) !important; border-radius: 999px !important;
}
.zs-chip[data-active="true"] { color: var(--accent-blue, #4072e5) !important; border-color: currentColor !important; }
.zs-messages { flex: 1; overflow: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.zs-message { display: flex; }
.zs-user { justify-content: flex-end; }
.zs-bubble {
  max-width: 90%; padding: 8px 11px; border-radius: 10px;
  background: var(--fill-quinary, #f0f0f0); overflow-wrap: anywhere;
}
.zs-user .zs-bubble { background: var(--accent-blue10, #e8efff); }
.zs-assistant { flex-wrap: wrap; }
.zs-assistant .zs-bubble { max-width: 98%; background: transparent; padding: 0; }
.zs-assistant .zs-message-tools { width: 100%; }
.zs-bubble :is(p, ul, ol, blockquote, pre, table, h1, h2, h3, h4) { margin: 0 0 .55em; }
.zs-bubble pre, .zs-bubble code { font-family: ui-monospace, monospace; }
.zs-bubble pre { overflow: auto; padding: 8px; background: var(--fill-quinary, #f2f2f2); border-radius: 6px; }
.zs-bubble a { color: var(--accent-blue, #4072e5); }
.zs-aux { color: var(--fill-secondary); font-size: 11px; padding: 2px 4px; }
.zs-message-tools {
  display: flex; gap: 4px; margin-top: 3px;
}
.zs-message-tools button {
  appearance: none; border: 0; background: transparent; color: var(--fill-secondary, #666);
  padding: 1px 5px; border-radius: 4px; cursor: pointer; font: inherit; font-size: 11px;
}
.zs-message-tools button:hover { background: var(--fill-quinary, #eee); }
.zs-reasoning {
  margin-top: 4px; color: var(--fill-secondary, #666); font-size: 11px;
}
.zs-reasoning summary { cursor: pointer; }
.zs-reasoning pre {
  max-height: 180px; overflow: auto; margin: 4px 0 0; padding: 6px;
  background: var(--fill-quinary, #f2f2f2); white-space: pre-wrap;
}
.zs-agent-event {
  margin-top: 6px; padding: 4px 7px; border-left: 2px solid var(--accent-blue, #4072e5);
  color: var(--fill-secondary, #666); font-size: 11px; background: var(--fill-quinary, #f6f6f6);
}
.zs-composer {
  display: flex; gap: 8px; align-items: flex-end; padding: 10px 12px;
  border-top: 1px solid var(--color-border50, #ddd);
}
.zs-prompt-select {
  flex: 0 0 auto;
  max-width: 92px;
  border: 1px solid var(--zs-border);
  border-radius: 6px;
  background: var(--material-background, #fff);
  color: var(--zs-fg);
  font: inherit;
  font-size: 11px;
}
.zs-composer textarea {
  flex: 1; resize: none; box-sizing: border-box; min-height: 36px; max-height: 160px;
  padding: 8px 10px; border: 1px solid var(--color-border50, #ccc); border-radius: 7px;
  background: var(--material-background, #fff); color: inherit; font: inherit;
}
.zs-composer button {
  appearance: none; border: 0; border-radius: 7px; padding: 8px 14px;
  background: var(--accent-blue, #4072e5); color: #fff; cursor: pointer; font: inherit;
}
.zs-composer button:disabled { opacity: .5; cursor: default; }
.zs-status { min-height: 18px; padding: 0 12px 8px; color: var(--fill-secondary, #777); font-size: 11px; }
`;

function messageText(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

function readPromptEntries(): Array<{ name: string; text: string }> {
  const raw = String(getPref("prompt.text") ?? "[]");
  try {
    const parsed = JSON.parse(raw) as Array<{ name?: unknown; text?: unknown }>;
    return Array.isArray(parsed)
      ? parsed
          .filter((entry) => entry && typeof entry.name === "string")
          .map((entry) => ({
            name: String(entry.name),
            text: String(entry.text ?? ""),
          }))
          .filter((entry) => entry.text)
      : [];
  } catch {
    return [];
  }
}
