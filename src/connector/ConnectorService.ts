import { getPref } from "../utils/prefs";
import { logError } from "../utils/log";

const POLL_HOLD_MS = 25_000;
const SESSION_IDLE_MS = 120_000;
const ASK_TIMEOUT_MS = 180_000;
const MAX_TASKS = 10;

type ConnectorResponse = (
  code: number,
  contentType: string,
  body: string,
) => void;

interface ConnectorMessage {
  type: "text" | "file";
  text?: string;
  name?: string;
  base64String?: string;
  mimeType?: string;
}

interface ConnectorTask {
  id: string;
  type: "request";
  status: "pending" | "sent" | "done" | "error";
  messages: ConnectorMessage[];
  responseText: string;
  finishReason?: string;
  startedAt: number;
  onUpdate?: (text: string) => void;
  resolve?: (text: string) => void;
  reject?: (error: Error) => void;
}

interface PendingPoll {
  callback: ConnectorResponse;
  timer: ReturnType<typeof setTimeout>;
}

interface ConnectorSession {
  secret: string;
  ai: string;
  client: string;
  version: string;
  url: string;
  capabilities: string[];
  lastSeen: number;
}

export interface ConnectorSnapshot {
  enabled: boolean;
  mode: string;
  connected: boolean;
  ai: string;
  client: string;
  version: string;
  url: string;
  capabilities: string[];
}

function randomId(length = 10): string {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return value;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function jsonResponse(value: unknown): string {
  return JSON.stringify(value);
}

function imageParts(
  images: unknown[],
): Array<ConnectorMessage & { type: "file" }> {
  const messages: Array<ConnectorMessage & { type: "file" }> = [];
  for (const [index, image] of images.entries()) {
    if (typeof image !== "string" || !image.startsWith("data:image/")) continue;
    const comma = image.indexOf(",");
    if (comma < 0) continue;
    const header = image.slice(5, comma);
    const mimeType = header.split(";")[0] || "image/png";
    const extension = mimeType.split("/")[1] || "png";
    messages.push({
      type: "file",
      name: `image-${index + 1}.${extension.replace(/[^a-z0-9]/gi, "") || "png"}`,
      base64String: image.slice(comma + 1),
      mimeType,
    });
  }
  return messages;
}

/**
 * The browser-side connector is a local protocol, not an LLM transport. It
 * keeps one browser AI session alive, queues prompts, and streams updates back
 * through the same HTTP endpoint the userscript polls.
 */
export class ConnectorService {
  private session?: ConnectorSession;
  private tasks: ConnectorTask[] = [];
  private pendingPoll?: PendingPoll;
  private readonly listeners = new Set<(value: ConnectorSnapshot) => void>();
  private expiryTimer?: ReturnType<typeof setInterval>;

  public constructor() {
    this.expiryTimer = setInterval(() => this.expireIfIdle(), 15_000);
    const timer = this.expiryTimer as unknown as { unref?: () => void };
    timer.unref?.();
  }

  public snapshot(): ConnectorSnapshot {
    const session = this.session;
    return {
      enabled: getPref("ZoteroScribeConnector.enable") !== false,
      mode: String(getPref("ZoteroScribeConnector.mode") ?? "userscript"),
      connected: Boolean(session && this.isSessionFresh(session)),
      ai: session?.ai ?? "",
      client: session?.client ?? "",
      version: session?.version ?? "",
      url: session?.url ?? "",
      capabilities: session?.capabilities ?? [],
    };
  }

  public isAvailable(): boolean {
    const snapshot = this.snapshot();
    return (
      snapshot.enabled && snapshot.mode === "userscript" && snapshot.connected
    );
  }

  public subscribe(listener: (value: ConnectorSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  public reset(): void {
    this.session = undefined;
    this.endPendingPoll({ error: "SESSION_EXPIRED" });
    for (const task of this.tasks) {
      if (task.status === "pending" || task.status === "sent") {
        task.status = "error";
        task.reject?.(new Error("Connector session ended"));
      }
    }
    this.emit();
  }

  public dispose(): void {
    if (this.expiryTimer) clearInterval(this.expiryTimer);
    this.expiryTimer = undefined;
    this.reset();
    this.listeners.clear();
  }

  public async ask(
    prompt: string,
    images: unknown[] = [],
    onUpdate?: (text: string) => void,
  ): Promise<string> {
    if (!this.isAvailable()) {
      throw new Error(
        "Zotero Scribe Connector is not connected. Open an AI site with the userscript.",
      );
    }
    if (
      this.tasks.some(
        (task) => task.status === "pending" || task.status === "sent",
      )
    ) {
      throw new Error("Zotero Scribe Connector is busy with another prompt.");
    }
    const task: ConnectorTask = {
      id: randomId(8),
      type: "request",
      status: "pending",
      messages: [...imageParts(images), { type: "text", text: prompt }],
      responseText: "",
      startedAt: Date.now(),
      onUpdate,
    };
    this.tasks.push(task);
    if (this.tasks.length > MAX_TASKS) this.tasks.shift();
    const answer = new Promise<string>((resolve, reject) => {
      task.resolve = resolve;
      task.reject = reject;
      const timeout = setTimeout(() => {
        if (task.status === "done" || task.status === "error") return;
        task.status = "error";
        task.finishReason = "absolute-timeout";
        task.reject?.(new Error("Browser AI did not answer in time."));
      }, ASK_TIMEOUT_MS);
      const settle = task.resolve;
      task.resolve = (value) => {
        clearTimeout(timeout);
        settle?.(value);
      };
    });
    this.deliverNextTask();
    return answer;
  }

  public handleRequest(data: unknown, send: ConnectorResponse): void {
    try {
      if (!data || typeof data !== "object") {
        this.handleProbe(send);
        return;
      }
      const request = data as Record<string, unknown>;
      const action = request.action;
      switch (action) {
        case "connect":
          this.handleConnect(request, send);
          break;
        case "poll":
          this.handlePoll(request, send);
          break;
        case "update":
          this.handleUpdate(request, send);
          break;
        case "disconnect":
          this.handleDisconnect(request, send);
          break;
        case "probe":
        default:
          this.handleProbe(send);
          break;
      }
    } catch (error) {
      logError("[ZoteroScribe] Connector request failed", error);
      send(500, "application/json", jsonResponse({ error: "INTERNAL_ERROR" }));
    }
  }

  private handleProbe(send: ConnectorResponse): void {
    send(
      200,
      "application/json",
      jsonResponse({
        status: "available",
        connector: "zotero-scribe",
        version: "1.0.0",
      }),
    );
  }

  private handleConnect(
    request: Record<string, unknown>,
    send: ConnectorResponse,
  ): void {
    if (getPref("ZoteroScribeConnector.enable") === false) {
      send(
        200,
        "application/json",
        jsonResponse({ error: "CONNECTOR_DISABLED" }),
      );
      return;
    }
    if (
      String(getPref("ZoteroScribeConnector.mode") ?? "userscript") !==
      "userscript"
    ) {
      send(
        200,
        "application/json",
        jsonResponse({ error: "CONNECTOR_MODE_MISMATCH" }),
      );
      return;
    }
    const secret = stringValue(request.sessionSecret);
    if (!secret) {
      send(
        200,
        "application/json",
        jsonResponse({ error: "SESSION_SECRET_REQUIRED" }),
      );
      return;
    }
    this.session = {
      secret,
      ai: stringValue(request.ai) || "Browser AI",
      client: stringValue(request.client) || "userscript",
      version: stringValue(request.version) || "unknown",
      url: stringValue(request.url),
      capabilities: Array.isArray(request.capabilities)
        ? request.capabilities.filter(
            (value): value is string => typeof value === "string",
          )
        : [],
      lastSeen: Date.now(),
    };
    this.emit();
    send(
      200,
      "application/json",
      jsonResponse({
        status: "connected",
        ai: this.session.ai,
        client: this.session.client,
      }),
    );
  }

  private handlePoll(
    request: Record<string, unknown>,
    send: ConnectorResponse,
  ): void {
    if (!this.authorize(request, send)) return;
    this.endPendingPoll({ error: "SESSION_EXPIRED" });
    const task = this.tasks.find((candidate) => candidate.status === "pending");
    if (task) {
      this.sendTask(task, send);
      return;
    }
    const timer = setTimeout(() => {
      if (this.pendingPoll?.callback === send) {
        this.pendingPoll = undefined;
        send(200, "application/json", "{}");
      }
    }, POLL_HOLD_MS);
    this.pendingPoll = { callback: send, timer };
  }

  private handleUpdate(
    request: Record<string, unknown>,
    send: ConnectorResponse,
  ): void {
    if (!this.authorize(request, send)) return;
    const id = stringValue(request.id);
    const task = this.tasks.find((candidate) => candidate.id === id);
    if (!task || task.status === "error") {
      send(200, "application/json", jsonResponse({ error: "TASK_NOT_FOUND" }));
      return;
    }
    const text = typeof request.text === "string" ? request.text : "";
    const isDone = Boolean(request.isDone);
    if (text !== task.responseText || isDone) {
      task.responseText = text;
      task.onUpdate?.(text);
    }
    if (isDone) {
      task.status = "done";
      task.finishReason = stringValue(request.finishReason) || "completed";
      task.resolve?.(text);
      this.deliverNextTask();
    }
    send(200, "application/json", jsonResponse({ status: "ok" }));
  }

  private handleDisconnect(
    request: Record<string, unknown>,
    send: ConnectorResponse,
  ): void {
    if (!this.authorize(request, send)) return;
    this.session = undefined;
    this.endPendingPoll({ error: "SESSION_EXPIRED" });
    this.emit();
    send(200, "application/json", jsonResponse({ status: "disconnected" }));
  }

  private authorize(
    request: Record<string, unknown>,
    send: ConnectorResponse,
  ): boolean {
    const secret = stringValue(request.sessionSecret);
    if (!this.session || !secret || secret !== this.session.secret) {
      send(200, "application/json", jsonResponse({ error: "SESSION_EXPIRED" }));
      return false;
    }
    this.session.lastSeen = Date.now();
    return true;
  }

  private sendTask(task: ConnectorTask, send: ConnectorResponse): void {
    this.endPendingPoll({ error: "SESSION_EXPIRED" });
    task.status = "sent";
    send(
      200,
      "application/json",
      jsonResponse({
        task: {
          id: task.id,
          type: "request",
          messages: task.messages,
          responseText: task.responseText,
          startedAt: task.startedAt,
        },
      }),
    );
  }

  private deliverNextTask(): void {
    if (!this.pendingPoll) return;
    const task = this.tasks.find((candidate) => candidate.status === "pending");
    if (!task) return;
    const waiter = this.pendingPoll;
    this.pendingPoll = undefined;
    clearTimeout(waiter.timer);
    this.sendTask(task, waiter.callback);
  }

  private endPendingPoll(body: unknown): void {
    if (!this.pendingPoll) return;
    const waiter = this.pendingPoll;
    this.pendingPoll = undefined;
    clearTimeout(waiter.timer);
    waiter.callback(200, "application/json", jsonResponse(body));
  }

  private expireIfIdle(): void {
    if (!this.session) return;
    if (this.isSessionFresh(this.session)) return;
    this.session = undefined;
    this.endPendingPoll({ error: "SESSION_EXPIRED" });
    this.emit();
  }

  private isSessionFresh(session: ConnectorSession): boolean {
    return Date.now() - session.lastSeen <= SESSION_IDLE_MS;
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (error) {
        logError("[ZoteroScribe] Connector listener failed", error);
      }
    }
  }
}

let singleton: ConnectorService | undefined;

export function getConnectorService(): ConnectorService {
  singleton ??= new ConnectorService();
  return singleton;
}
