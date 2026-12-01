export interface EmbeddingDocument {
  id: number;
  text: string;
  title?: string;
}

export interface EmbeddingHit {
  id: number;
  score: number;
  title?: string;
}

/**
 * Local, deterministic embedding index used for hybrid retrieval. It does not
 * require a remote embedding service and never sends library text anywhere.
 * The vector is a hashed bag of word and CJK n-gram features; cosine similarity
 * gives a stable semantic-ish ranking that can be combined with keyword hits.
 */
export class EmbeddingIndex {
  private readonly dimensions = 128;
  private readonly vectors = new Map<number, number[]>();
  private readonly documents = new Map<number, EmbeddingDocument>();

  public build(documents: EmbeddingDocument[]): void {
    this.vectors.clear();
    this.documents.clear();
    for (const document of documents) {
      this.documents.set(document.id, document);
      this.vectors.set(document.id, this.embed(document.text));
    }
  }

  /**
   * Fill the index with vectors produced by a remote embedding service. The
   * caller supplies one vector per document in the same order as `documents`.
   */
  public buildFromVectors(
    documents: EmbeddingDocument[],
    vectors: number[][],
  ): void {
    this.vectors.clear();
    this.documents.clear();
    documents.forEach((document, index) => {
      const vector = vectors[index];
      if (!vector?.length) return;
      this.documents.set(document.id, document);
      this.vectors.set(document.id, vector);
    });
    if (documents.length && !this.vectors.size) {
      throw new Error("Embedding service returned no usable vectors.");
    }
  }

  public search(query: string, topK = 8): EmbeddingHit[] {
    return this.searchVector(this.embed(query), topK);
  }

  public searchVector(queryVector: number[], topK = 8): EmbeddingHit[] {
    const hits: EmbeddingHit[] = [];
    for (const [id, vector] of this.vectors) {
      hits.push({
        id,
        score: cosine(queryVector, vector),
        title: this.documents.get(id)?.title,
      });
    }
    return hits
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(30, topK)));
  }

  public embed(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    for (const token of tokenize(text)) {
      const hash = hashToken(token);
      vector[Math.abs(hash) % this.dimensions] += 1;
    }
    return normalize(vector);
  }
}

function tokenize(text: string): string[] {
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  const words = normalized.match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  const cjk = normalized.match(/[\u3400-\u9fff]+/gu) ?? [];
  const grams: string[] = [];
  for (const run of cjk) {
    const chars = Array.from(run);
    for (let index = 0; index < chars.length - 1; index += 1) {
      grams.push(chars[index] + chars[index + 1]);
    }
    if (chars.length === 1) grams.push(run);
  }
  return [...new Set([...words, ...grams])];
}

function hashToken(token: string): number {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash;
}

function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm ? vector.map((value) => value / norm) : vector;
}

function cosine(left: number[], right: number[]): number {
  let value = 0;
  for (let index = 0; index < left.length; index += 1) {
    value += left[index] * right[index];
  }
  return value;
}
