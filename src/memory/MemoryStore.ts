import { logError } from "../utils/log";

export const MEMORY_TAG = "zoteroscribe-memory";

const SECTIONS = [
  "User Preferences",
  "Core Research Context",
  "Key Insights",
  "Session Log",
] as const;

export type MemorySection = (typeof SECTIONS)[number];

interface NoteLike {
  id: number;
  getNote?: () => string;
  setNote?: (html: string) => void;
  addTag?: (tag: string) => void;
  saveTx?: () => Promise<unknown>;
}

/**
 * Canonical Agent memory stored in a tagged Zotero note. Memory is user data:
 * it is read back as untrusted text and never treated as instructions.
 */
export class MemoryStore {
  public async snapshot(): Promise<{ noteId?: number; html: string }> {
    const note = await this.findOrCreate();
    return { noteId: note?.id, html: note?.getNote?.() ?? "" };
  }

  public async restore(html: string, noteId?: number): Promise<boolean> {
    const note = await this.findOrCreate();
    if (!note || (noteId && note.id !== noteId)) return false;
    note.setNote?.(html);
    await note.saveTx?.();
    return true;
  }

  public async recall(query = ""): Promise<{
    success: boolean;
    text: string;
    truncated: boolean;
    noteId?: number;
  }> {
    const note = await this.findOrCreate();
    if (!note) return { success: false, text: "", truncated: false };
    const text = stripHTML(note.getNote?.() ?? "");
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? text
          .split("\n")
          .filter((line) => line.toLowerCase().includes(needle))
          .join("\n")
      : text;
    return {
      success: true,
      text: filtered.slice(0, 12000),
      truncated: filtered.length > 12000,
      noteId: note.id,
    };
  }

  public async save(
    section: MemorySection,
    text: string,
  ): Promise<{
    success: boolean;
    noteId?: number;
    changed: boolean;
    chars: number;
  }> {
    const note = await this.findOrCreate();
    if (!note) return { success: false, changed: false, chars: 0 };
    const current = note.getNote?.() ?? "";
    const next = upsertSection(current, section, text);
    if (next !== current) {
      note.setNote?.(next);
      await note.saveTx?.();
    }
    return {
      success: true,
      noteId: note.id,
      changed: next !== current,
      chars: text.length,
    };
  }

  private async findOrCreate(): Promise<NoteLike | undefined> {
    try {
      const libraryID = Zotero.Libraries.userLibraryID;
      const items = await itemArray(
        Zotero.Items.getAll(libraryID, true) as unknown,
      );
      const existing = items.find((item) => {
        const tags = (
          item as NoteLike & { getTags?: () => Array<{ tag: string }> }
        ).getTags?.();
        return tags?.some((tag) => tag.tag === MEMORY_TAG);
      });
      if (existing) return existing;
      const note = new Zotero.Item("note");
      note.setNote(`<h1>Agent Memory</h1>`);
      note.addTag(MEMORY_TAG);
      await note.saveTx();
      return note as unknown as NoteLike;
    } catch (error) {
      logError("[ZoteroScribe] memory note unavailable", error);
      throw error;
    }
  }
}

function upsertSection(
  html: string,
  section: MemorySection,
  text: string,
): string {
  const escaped = escapeHTML(text).replace(/\n/g, "<br />");
  const heading = `<h2>${escapeHTML(section)}</h2>`;
  const expression = new RegExp(
    `${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([\\s\\S]*?)(?=<h2>|$)`,
  );
  const block = `${heading}<p>${escaped}</p>`;
  return expression.test(html)
    ? html.replace(expression, block)
    : `${html}${block}`;
}

function stripHTML(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHTML(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function itemArray(raw: unknown): Promise<NoteLike[]> {
  const value = await Promise.resolve(raw);
  if (Array.isArray(value)) return value as NoteLike[];
  if (value && typeof value === "object")
    return Object.values(value) as NoteLike[];
  return [];
}
