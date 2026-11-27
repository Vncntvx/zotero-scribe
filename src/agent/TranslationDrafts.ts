export interface TranslationDraftEntry {
  itemId: number;
  field: string;
  original: string;
  translated: string;
}

/**
 * Translation drafts are produced by `translateItemAbstracts` and consumed by
 * `setItemFieldsBatch`. The model never has to copy long translated text through
 * a second tool call, which is both safer and cheaper.
 */
export class TranslationDrafts {
  private readonly drafts = new Map<string, TranslationDraftEntry[]>();
  private counter = 0;

  public create(entries: TranslationDraftEntry[]): string {
    this.counter += 1;
    const id = `tr-${Date.now().toString(36)}-${this.counter}`;
    this.drafts.set(
      id,
      entries.map((entry) => ({ ...entry })),
    );
    return id;
  }

  public get(id: string): TranslationDraftEntry[] | undefined {
    const entries = this.drafts.get(id);
    return entries ? entries.map((entry) => ({ ...entry })) : undefined;
  }

  public asFields(
    id: string,
  ): Array<{ itemId: number; fields: Record<string, string> }> {
    const entries = this.get(id);
    if (!entries) throw new Error(`Unknown translation draft: ${id}`);
    return entries.map((entry) => ({
      itemId: entry.itemId,
      fields: { [entry.field]: entry.translated },
    }));
  }
}
