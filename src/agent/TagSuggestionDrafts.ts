export interface TagSuggestion {
  itemId: number;
  tags: string[];
  reason?: string;
}

/**
 * A read-only tag suggestion draft. `suggestTagsForItems` never mutates the
 * library; `applyTagSuggestionDraft` applies exactly the stored draft after
 * approval.
 */
export class TagSuggestionDrafts {
  private readonly drafts = new Map<string, TagSuggestion[]>();
  private counter = 0;

  public create(suggestions: TagSuggestion[]): string {
    this.counter += 1;
    const id = `tag-${Date.now().toString(36)}-${this.counter}`;
    this.drafts.set(
      id,
      suggestions.map((entry) => ({ ...entry, tags: [...entry.tags] })),
    );
    return id;
  }

  public get(id: string): TagSuggestion[] | undefined {
    const entries = this.drafts.get(id);
    return entries
      ? entries.map((entry) => ({ ...entry, tags: [...entry.tags] }))
      : undefined;
  }

  public latest(): { id: string; entries: TagSuggestion[] } | undefined {
    const id = [...this.drafts.keys()].pop();
    if (!id) return undefined;
    return { id, entries: this.get(id) ?? [] };
  }
}
