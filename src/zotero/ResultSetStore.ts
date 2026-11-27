export interface ResultSetPage {
  resultSetId: string;
  total: number;
  offset: number;
  limit: number;
  itemIds: number[];
  hasMore: boolean;
}

/**
 * Bounded, durable-for-the-run result sets. Tools return an id instead of
 * dumping hundreds of item ids into model context; `getResultSetPage` reads
 * metadata in small pages.
 */
export class ResultSetStore {
  private readonly sets = new Map<
    string,
    { ids: number[]; title: string; createdAt: number }
  >();
  private counter = 0;

  public create(ids: number[], title = "Result set"): string {
    this.counter += 1;
    const id = `rs-${Date.now().toString(36)}-${this.counter}`;
    this.sets.set(id, {
      ids: [...new Set(ids)],
      title,
      createdAt: Date.now(),
    });
    return id;
  }

  public get(id: string): { ids: number[]; title: string } | undefined {
    const entry = this.sets.get(id);
    return entry ? { ids: entry.ids, title: entry.title } : undefined;
  }

  public page(id: string, offset = 0, limit = 50): ResultSetPage {
    const entry = this.sets.get(id);
    if (!entry) {
      throw new Error(`Unknown result set: ${id}`);
    }
    const start = Math.max(0, Math.floor(offset));
    const size = Math.max(1, Math.min(200, Math.floor(limit)));
    const itemIds = entry.ids.slice(start, start + size);
    return {
      resultSetId: id,
      total: entry.ids.length,
      offset: start,
      limit: size,
      itemIds,
      hasMore: start + size < entry.ids.length,
    };
  }

  public list(): Array<{ id: string; title: string; count: number }> {
    return [...this.sets.entries()].map(([id, entry]) => ({
      id,
      title: entry.title,
      count: entry.ids.length,
    }));
  }
}
