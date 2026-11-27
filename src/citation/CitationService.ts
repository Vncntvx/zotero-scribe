export interface CitationRecord {
  marker: string;
  attachmentId?: number;
  itemId?: number;
  page?: number;
  pageLabel?: string;
  quote: string;
  title?: string;
}

interface CitationScope {
  markers: Map<string, CitationRecord>;
  paraDocs: Map<number, CitationRecord>;
  sourceDocs: Map<string, CitationRecord>;
}

function normalizeMarker(marker: unknown): string {
  return String(marker ?? "")
    .trim()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .toLowerCase();
}

function normalizeScope(scope?: string): string {
  return String(scope ?? "default");
}

/**
 * Compatibility registry matching the runtime facade exposed by the original
 * bundle. The agent and citation UI use the default scope; reader embeddings
 * can attach a scope or source documents without leaking markers across runs.
 */
export class CitationRegistry {
  private readonly scopes = new Map<string, CitationScope>();
  private readonly containerSources = new WeakMap<object, CitationRecord[]>();
  private readonly containerScopes = new WeakMap<object, string>();

  private scopeStore(
    scope?: string,
    create = false,
  ): CitationScope | undefined {
    const key = normalizeScope(scope);
    let store = this.scopes.get(key);
    if (!store && create) {
      store = {
        markers: new Map(),
        paraDocs: new Map(),
        sourceDocs: new Map(),
      };
      this.scopes.set(key, store);
    }
    return store;
  }

  public clearScope(scope?: string): void {
    if (scope === undefined) {
      this.scopes.clear();
      return;
    }
    this.scopes.delete(normalizeScope(scope));
  }

  public registerMarker(
    marker: string,
    record: Omit<CitationRecord, "marker"> & { marker?: string },
    scope?: string,
  ): CitationRecord | undefined {
    const key = normalizeMarker(marker);
    if (!key || !record) return undefined;
    const entry = {
      ...record,
      marker: record.marker || `[${key}]`,
    } as CitationRecord;
    this.scopeStore(scope, true)!.markers.set(key, entry);
    const para = Number(entry.page);
    if (Number.isFinite(para)) this.registerParaDoc(para, entry, scope);
    return entry;
  }

  public getByMarker(
    marker: string,
    scope?: string,
  ): CitationRecord | undefined {
    return this.scopeStore(scope)?.markers.get(normalizeMarker(marker));
  }

  public list(scope?: string): CitationRecord[] {
    const values = [...(this.scopeStore(scope)?.markers.values() ?? [])];
    const seen = new Set<string>();
    return values.filter((entry) => {
      if (seen.has(entry.marker)) return false;
      seen.add(entry.marker);
      return true;
    });
  }

  public registerParaDoc(
    paraIndex: number,
    record: Omit<CitationRecord, "marker"> & { marker?: string },
    scope?: string,
  ): CitationRecord | undefined {
    if (!Number.isFinite(paraIndex) || paraIndex < 0 || !record) {
      return undefined;
    }
    const entry = {
      ...record,
      marker: record.marker || `[para-${paraIndex}]`,
    } as CitationRecord;
    const store = this.scopeStore(scope, true)!;
    store.paraDocs.set(paraIndex, entry);
    store.markers.set(`para-${paraIndex}`, entry);
    return entry;
  }

  public getByParaN(
    paraIndex: number,
    scope?: string,
  ): CitationRecord | undefined {
    return this.scopeStore(scope)?.paraDocs.get(paraIndex);
  }

  public registerSourceDoc(
    sourceKey: string,
    record: CitationRecord,
    scope?: string,
  ): void {
    if (!sourceKey || !record) return;
    this.scopeStore(scope, true)!.sourceDocs.set(String(sourceKey), record);
  }

  public getBySourceKey(
    sourceKey: string,
    scope?: string,
  ): CitationRecord | undefined {
    return this.scopeStore(scope)?.sourceDocs.get(String(sourceKey));
  }

  public setContainerScope(container: object, scope?: string): void {
    if (!container) return;
    if (scope) this.containerScopes.set(container, normalizeScope(scope));
    else this.containerScopes.delete(container);
  }

  public getScopeForContainer(container: object | null): string | undefined {
    let current: object | null = container;
    while (current) {
      const scope = this.containerScopes.get(current);
      if (scope) return scope;
      current =
        (current as { parentElement?: object | null }).parentElement ?? null;
    }
    return undefined;
  }

  public registerContainerSources(
    container: object,
    sources: CitationRecord[],
    scope?: string,
  ): CitationRecord[] {
    if (!container) return [];
    const unique: CitationRecord[] = [];
    const seen = new Set<string>();
    for (const source of Array.isArray(sources) ? sources : []) {
      const key = source.marker || source.quote;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(source);
      if (source.marker) this.registerMarker(source.marker, source, scope);
      const para = Number(source.page);
      if (Number.isFinite(para)) this.registerParaDoc(para, source, scope);
      this.registerSourceDoc(key, source, scope);
    }
    this.containerSources.set(container, unique);
    if (scope) this.setContainerScope(container, scope);
    return unique;
  }

  public getFromContainer(container: object | null): CitationRecord[] {
    let current: object | null = container;
    while (current) {
      const sources = this.containerSources.get(current);
      if (sources) return sources;
      current =
        (current as { parentElement?: object | null }).parentElement ?? null;
    }
    return [];
  }

  public hasContainerSourceBoundary(): boolean {
    return false;
  }
}

/**
 * Evidence registry for PDF search, page extraction and vision analysis. Every
 * returned snippet carries a stable marker; the model can cite it without
 * inventing page numbers, and the UI can resolve it back to the source.
 */
export class CitationService {
  private readonly records = new Map<string, CitationRecord>();
  private counter = 0;
  public readonly registry = new CitationRegistry();

  public register(record: Omit<CitationRecord, "marker">): CitationRecord {
    this.counter += 1;
    const marker = `zgp-${Date.now().toString(36)}-${this.counter}`;
    const entry = { ...record, marker };
    this.records.set(marker, entry);
    this.registry.registerMarker(marker, entry);
    return entry;
  }

  public get(marker: string): CitationRecord | undefined {
    return this.records.get(marker) ?? this.registry.getByMarker(marker);
  }

  public list(): CitationRecord[] {
    const own = [...this.records.values()];
    const seen = new Set(own.map((entry) => entry.marker));
    return [
      ...own,
      ...this.registry.list().filter((entry) => !seen.has(entry.marker)),
    ];
  }

  public footnotes(): string {
    if (!this.records.size) return "";
    return [...this.records.values()]
      .map((entry) => {
        const location = [
          entry.title,
          entry.pageLabel
            ? `p. ${entry.pageLabel}`
            : entry.page
              ? `p. ${entry.page}`
              : "",
        ]
          .filter(Boolean)
          .join(", ");
        return `[^${entry.marker}]: ${location || "source"} — ${entry.quote}`;
      })
      .join("\n");
  }

  public appendFootnotes(markdown: string): string {
    const notes = this.footnotes();
    return notes ? `${markdown}\n\n${notes}` : markdown;
  }
}
