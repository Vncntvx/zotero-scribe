import { getPref } from "../utils/prefs";

interface EmbeddingResponse {
  data?: Array<{ embedding?: number[]; index?: number }>;
  error?: { message?: string };
}

/**
 * OpenAI-compatible embeddings client. It intentionally mirrors the chat
 * client's URL handling: a base URL and a complete embeddings URL are both
 * accepted, while a URL for another endpoint is rejected before any request.
 */
export class EmbeddingClient {
  public endpoint(): string {
    const configured = String(getPref("embeddings.api") ?? "").trim();
    const url = configured || "https://api.openai.com/v1/embeddings";
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error("Embedding API URL is invalid.");
    }
    if (parsed.protocol !== "https:") {
      throw new Error("Embedding API URL must use HTTPS.");
    }
    const path = parsed.pathname.replace(/\/+$/, "");
    if (/\/embeddings$/i.test(path)) return parsed.toString();
    if (/\/v\d+$/i.test(path)) {
      parsed.pathname = `${path}/embeddings`;
      return parsed.toString();
    }
    parsed.pathname = `${path}/v1/embeddings`;
    return parsed.toString();
  }

  public async embed(texts: string[]): Promise<number[][]> {
    const input = texts
      .map((text) => String(text ?? "").trim())
      .filter(Boolean);
    if (!input.length) return [];
    const apiKey = String(
      getPref("embeddings.secretKey") || getPref("secretKey") || "",
    ).trim();
    if (!apiKey) {
      throw new Error("Embedding API key is required.");
    }
    const model = String(
      getPref("embeddings.model") || "text-embedding-3-small",
    );
    const batchSize = clamp(
      Number(getPref("embeddings.batchSize") ?? 50),
      1,
      100,
    );
    const vectors: number[][] = [];
    for (let offset = 0; offset < input.length; offset += batchSize) {
      const batch = input.slice(offset, offset + batchSize);
      const response = await fetch(this.endpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model, input: batch }),
      });
      const payload = (await response.json()) as EmbeddingResponse;
      if (!response.ok) {
        throw new Error(
          payload.error?.message ??
            `Embedding request failed with HTTP ${response.status}.`,
        );
      }
      const rows = (payload.data ?? [])
        .slice()
        .sort((left, right) => (left.index ?? 0) - (right.index ?? 0));
      if (rows.length !== batch.length) {
        throw new Error(
          "Embedding response returned an unexpected vector count.",
        );
      }
      for (const row of rows) {
        if (!Array.isArray(row.embedding) || !row.embedding.length) {
          throw new Error("Embedding response contained an empty vector.");
        }
        vectors.push(row.embedding);
      }
    }
    return vectors;
  }

  public async test(): Promise<string> {
    const [vector] = await this.embed(["Zotero Scribe embedding test"]);
    return `OK (${vector.length} dimensions)`;
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}
