import { getPref } from "../utils/prefs";
import { logError } from "../utils/log";
import type { ChatMessage } from "../types";

interface ConversationFile {
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

/**
 * Small, explicit persistence layer for the chat transcript. The original
 * runtime used a SQLite database; the public behaviour here is the same:
 * conversations survive restarts and honor the configured history limit.
 */
export class ConversationStore {
  private filePath: string;
  private data: ConversationFile = {
    title: "New conversation",
    updatedAt: Date.now(),
    messages: [],
  };

  constructor(private readonly namespace: string) {
    const custom = String(getPref("storage.directory") ?? "").trim();
    this.filePath = PathUtils.join(
      custom || Zotero.DataDirectory.dir,
      namespace.replace(/[^\w.-]+/g, "-"),
      "chat-history.json",
    );
  }

  public get messages(): ChatMessage[] {
    return this.data.messages;
  }

  public async load(): Promise<void> {
    try {
      const text = await Zotero.File.getContentsAsync(this.filePath);
      if (!text) return;
      const parsed = JSON.parse(String(text)) as Partial<ConversationFile>;
      if (Array.isArray(parsed.messages)) {
        this.data = {
          title: String(parsed.title || "New conversation"),
          updatedAt: Number(parsed.updatedAt || Date.now()),
          messages: parsed.messages.filter(isMessage),
        };
      }
    } catch {
      // A missing/corrupt history file starts a new conversation.
    }
  }

  public async append(message: ChatMessage): Promise<void> {
    this.data.messages.push(message);
    const configuredLimit = Number(getPref("chatNumber") ?? 20);
    const limit = Number.isFinite(configuredLimit)
      ? Math.max(1, Math.min(100, configuredLimit))
      : 20;
    if (getPref("chatNumber.enabled") !== false) {
      this.data.messages = this.data.messages.slice(-limit * 2);
    }
    this.data.updatedAt = Date.now();
    await this.save();
  }

  public async replace(messages: ChatMessage[]): Promise<void> {
    this.data.messages = messages.slice();
    this.data.updatedAt = Date.now();
    await this.save();
  }

  public async clear(): Promise<void> {
    this.data = {
      title: "New conversation",
      updatedAt: Date.now(),
      messages: [],
    };
    await this.save();
  }

  public async save(): Promise<void> {
    try {
      const platformPath = PathUtils.parent(this.filePath);
      if (!platformPath) return;
      await IOUtils.makeDirectory(platformPath, {
        createAncestors: true,
        ignoreExisting: true,
      });
      await Zotero.File.putContentsAsync(
        this.filePath,
        JSON.stringify(this.data, null, 2),
      );
    } catch (error) {
      logError("[ZoteroScribe] conversation save failed", error);
    }
  }

  public setTitle(title: string): void {
    this.data.title = title.slice(0, 120) || "New conversation";
  }

  public title(): string {
    return this.data.title;
  }
}

function isMessage(message: unknown): message is ChatMessage {
  const candidate = message as ChatMessage;
  return (
    !!candidate &&
    typeof candidate.content === "string" &&
    ["user", "assistant", "system", "tool"].includes(candidate.role)
  );
}
